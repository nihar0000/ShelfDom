/**
 * Conversations and messages (SPEC.md FR-MSG-01 to 08, §4.7.13).
 * One conversation per (copy, buyer). Message IDs are ULIDs and the ordering
 * key, so `GET …/messages?after=<id>` returns exactly the newer messages.
 */
import { and, desc, eq, gt, lt, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CONVERSATION_GRACE_DAYS,
  NEW_ACCOUNT_HOURS,
  NEW_CONVERSATIONS_PER_DAY,
  NEW_CONVERSATIONS_PER_DAY_NEW_ACCOUNT,
} from "../../shared/constants.ts";
import { DAY_MS, dayBucket, HOUR_MS, toIso } from "../../shared/dates.ts";
import { newId } from "../../shared/ids.ts";
import type {
  Conversation,
  Message,
  MessagesPage,
  MessagesQuery,
  PostMessageInput,
  StartConversationInput,
} from "../../shared/schemas/messages.ts";
import type { Db } from "../db/client.ts";
import { conversations, copies, messages, type UserRow, users, works } from "../db/schema.ts";
import { isUniqueViolation } from "../db/sql.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";
import { assertNotBlocked, isBlockedEitherWay } from "./blocks.ts";
import { toWorkDto } from "./catalog/works-repo.ts";
import { notify } from "./notifications.ts";
import { loadUsersPublic } from "./profile.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;
type ConversationRow = typeof conversations.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

export const CONVERSATION_GRACE_MS = CONVERSATION_GRACE_DAYS * DAY_MS;
const PREVIEW_MAX = 80;

let lastMessageMs = 0;
/**
 * Message IDs with a strictly increasing time part within this isolate, so two
 * messages in the same millisecond still sort in posting order.
 * shortcut: isolates don't coordinate; two posts to one conversation from different isolates in the same millisecond could sort either way — acceptable at this scale, revisit with a per-conversation sequence if it ever matters.
 */
export function newMessageId(now: number): string {
  lastMessageMs = Math.max(now, lastMessageMs + 1);
  return newId("msg", lastMessageMs);
}

function preview(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_MAX ? `${flat.slice(0, PREVIEW_MAX - 1)}…` : flat;
}

/**
 * Statements that post a system message (FR-MSG-06) and bump the conversation.
 * Run them inside the caller's batch.
 */
export function systemMessageStatements(
  db: Db,
  conversationId: string,
  event: string,
  body: string,
  now: number,
) {
  const id = newMessageId(now);
  return [
    db.insert(messages).values({
      id,
      conversationId,
      senderId: null,
      kind: "system",
      body,
      systemEvent: event,
      createdAt: now,
    }),
    db
      .update(conversations)
      .set({ lastMessageAt: now, lastMessagePreview: preview(body) })
      .where(eq(conversations.id, conversationId)),
  ] as const;
}

/** Like `systemMessageStatements`, but only applied if `guard` holds when the batch runs. */
export function guardedSystemMessageStatements(
  db: Db,
  conversationId: string,
  event: string,
  body: string,
  now: number,
  guard: SQL,
) {
  const id = newMessageId(now);
  return [
    db.run(
      sql`INSERT INTO messages (id, conversation_id, sender_id, kind, body, system_event, created_at) SELECT ${id}, ${conversationId}, NULL, 'system', ${body}, ${event}, ${now} WHERE ${guard}`,
    ),
    db
      .update(conversations)
      .set({ lastMessageAt: now, lastMessagePreview: preview(body) })
      .where(and(eq(conversations.id, conversationId), guard)),
  ] as const;
}

/** Make the conversation read-only `CONVERSATION_GRACE_DAYS` after a trade ends (FR-MSG-02). */
export function closeConversationStatement(db: Db, conversationId: string, endedAt: number) {
  return db
    .update(conversations)
    .set({ closedAt: endedAt + CONVERSATION_GRACE_MS })
    .where(eq(conversations.id, conversationId));
}

/** The conversation for (copy, buyer), created if missing (FR-MSG-01). */
export async function ensureConversation(
  db: Db,
  copy: { id: string; ownerId: string },
  buyerId: string,
  now: number,
): Promise<{ id: string; created: boolean }> {
  const existing = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.copyId, copy.id), eq(conversations.buyerId, buyerId)))
    .get();
  if (existing) return { id: existing.id, created: false };
  const id = newId("cnv", now);
  const [, found] = await db.batch([
    db
      .insert(conversations)
      .values({
        id,
        copyId: copy.id,
        sellerId: copy.ownerId,
        buyerId,
        lastMessageAt: now,
        createdAt: now,
      })
      .onConflictDoNothing(),
    db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.copyId, copy.id), eq(conversations.buyerId, buyerId))),
  ]);
  const row = found[0];
  if (!row) throw new Error("conversation upsert returned no row");
  return { id: row.id, created: row.id === id };
}

// ------------------------------------------------------------------- state

interface ConversationState {
  conv: ConversationRow;
  copyListing: boolean;
  workId: string;
  activeOfferId: string | null;
  tradeId: string | null;
  tradeArranging: boolean;
}

/**
 * FR-MSG-02: posting is allowed while the copy is a listing, while a
 * negotiation or trade between them is open, and until `closed_at` (30 days
 * after a trade ends). A deleted participant makes it read-only.
 */
function isReadOnly(state: ConversationState, now: number): boolean {
  const { conv } = state;
  if (conv.sellerId === null || conv.buyerId === null) return true;
  if (state.copyListing || state.activeOfferId !== null || state.tradeArranging) return false;
  return conv.closedAt === null || conv.closedAt <= now;
}

const IS_LISTING = sql<number>`(${copies.availability} = 'available' AND ${copies.visibility} <> 'private')`;
const ACTIVE_OFFER = sql<
  string | null
>`(SELECT o.id FROM offers o WHERE o.copy_id = ${conversations.copyId} AND o.buyer_id = ${conversations.buyerId} AND o.status = 'pending' LIMIT 1)`;
const LATEST_TRADE = sql<
  string | null
>`(SELECT t.id || ':' || t.status FROM trades t WHERE t.buyer_id = ${conversations.buyerId} AND t.copy_id = ${conversations.copyId} ORDER BY t.created_at DESC LIMIT 1)`;

function unreadFor(userId: string) {
  return sql<number>`(SELECT count(*) FROM messages m WHERE m.conversation_id = ${conversations.id}
    AND m.id > COALESCE(CASE WHEN ${conversations.sellerId} = ${userId} THEN ${conversations.sellerLastReadId} ELSE ${conversations.buyerLastReadId} END, '')
    AND (m.sender_id IS NULL OR m.sender_id <> ${userId}))`;
}

function selectConversations(db: Db, userId: string) {
  return db
    .select({
      conv: conversations,
      work: works,
      copyListing: IS_LISTING,
      activeOfferId: ACTIVE_OFFER,
      latestTrade: LATEST_TRADE,
      unread: unreadFor(userId),
    })
    .from(conversations)
    .innerJoin(copies, eq(copies.id, conversations.copyId))
    .innerJoin(works, eq(works.id, copies.workId));
}
type ConversationSelect = Awaited<
  ReturnType<ReturnType<typeof selectConversations>["all"]>
>[number];

function stateOf(row: ConversationSelect): ConversationState {
  const [tradeId, tradeStatus] = row.latestTrade ? row.latestTrade.split(":") : [null, null];
  return {
    conv: row.conv,
    copyListing: Boolean(row.copyListing),
    workId: row.work.id,
    activeOfferId: row.activeOfferId,
    tradeId: tradeId ?? null,
    tradeArranging: tradeStatus === "arranging",
  };
}

async function toConversationDtos(
  db: Db,
  config: CoversConfig,
  userId: string,
  rows: readonly ConversationSelect[],
  now: number,
): Promise<Conversation[]> {
  const counterpartOf = (conv: ConversationRow) =>
    conv.sellerId === userId ? conv.buyerId : conv.sellerId;
  const people = await loadUsersPublic(
    db,
    rows.map((row) => counterpartOf(row.conv)),
  );
  return rows.map((row) => {
    const state = stateOf(row);
    return {
      id: row.conv.id,
      copy: { id: row.conv.copyId, work: toWorkDto(config, row.work) },
      counterpart: people(counterpartOf(row.conv)),
      myRole: row.conv.sellerId === userId ? "seller" : "buyer",
      lastMessageAt: toIso(row.conv.lastMessageAt),
      lastMessagePreview: row.conv.lastMessagePreview,
      unreadCount: Number(row.unread),
      readOnly: isReadOnly(state, now),
      activeOfferId: state.activeOfferId,
      tradeId: state.tradeId,
    };
  });
}

const participant = (userId: string) =>
  or(eq(conversations.sellerId, userId), eq(conversations.buyerId, userId));

async function loadParticipant(
  db: Db,
  userId: string,
  conversationId: string,
): Promise<ConversationSelect> {
  const row = await selectConversations(db, userId)
    .where(and(eq(conversations.id, conversationId), participant(userId)))
    .get();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

// ------------------------------------------------------------------- read

const listCursor = z.object({ t: z.number().int(), id: z.string() });

/** `GET /conversations`, by last message, newest first. */
export async function listConversations(
  db: Db,
  config: CoversConfig,
  userId: string,
  query: { limit: number; cursor?: string | undefined },
  now: number,
): Promise<Page<Conversation>> {
  const filters: (SQL | undefined)[] = [participant(userId)];
  if (query.cursor) {
    const c = decodeCursor(listCursor, query.cursor);
    filters.push(sql`(${conversations.lastMessageAt}, ${conversations.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await selectConversations(db, userId)
    .where(and(...filters))
    .orderBy(desc(conversations.lastMessageAt), desc(conversations.id))
    .limit(query.limit + 1);
  const page = toPage(
    rows,
    query.limit,
    (row) => row,
    (row) => ({ t: row.conv.lastMessageAt, id: row.conv.id }),
  );
  return {
    items: await toConversationDtos(db, config, userId, page.items, now),
    nextCursor: page.nextCursor,
  };
}

export async function getConversation(
  db: Db,
  config: CoversConfig,
  userId: string,
  conversationId: string,
  now: number,
): Promise<Conversation> {
  const row = await loadParticipant(db, userId, conversationId);
  const [dto] = await toConversationDtos(db, config, userId, [row], now);
  if (!dto) throw new AppError("NOT_FOUND");
  return dto;
}

/** Conversations with at least one unread message (hot query: the inbox badge). */
export async function unreadConversationCount(db: Db, userId: string): Promise<number> {
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(conversations)
    .where(
      and(
        participant(userId),
        sql`EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = ${conversations.id}
          AND m.id > COALESCE(CASE WHEN ${conversations.sellerId} = ${userId} THEN ${conversations.sellerLastReadId} ELSE ${conversations.buyerLastReadId} END, '')
          AND (m.sender_id IS NULL OR m.sender_id <> ${userId}))`,
      ),
    )
    .get();
  return Number(row?.n ?? 0);
}

function toMessageDto(row: MessageRow, userId: string): Message {
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    kind: row.kind,
    body: row.body,
    systemEvent: row.systemEvent,
    createdAt: toIso(row.createdAt),
    mine: row.senderId === userId,
  };
}

/** `GET /conversations/:id/messages` (FR-MSG-04): ascending items, newest page by default. */
export async function listMessages(
  db: Db,
  userId: string,
  conversationId: string,
  query: MessagesQuery,
): Promise<MessagesPage> {
  await loadParticipant(db, userId, conversationId);
  const inConv = eq(messages.conversationId, conversationId);
  if (query.after) {
    const rows = await db
      .select()
      .from(messages)
      .where(and(inConv, gt(messages.id, query.after)))
      .orderBy(messages.id)
      .limit(query.limit);
    // `after` pages forward; older history is already on the client.
    return { items: rows.map((row) => toMessageDto(row, userId)), hasMoreBefore: false };
  }
  const rows = await db
    .select()
    .from(messages)
    .where(query.before ? and(inConv, lt(messages.id, query.before)) : inConv)
    .orderBy(desc(messages.id))
    .limit(query.limit + 1);
  const hasMoreBefore = rows.length > query.limit;
  return {
    items: rows
      .slice(0, query.limit)
      .reverse()
      .map((row) => toMessageDto(row, userId)),
    hasMoreBefore,
  };
}

/** `POST /conversations/:id/read`: moves the read marker forward only (FR-MSG-05). */
export async function markConversationRead(
  db: Db,
  userId: string,
  conversationId: string,
  lastMessageId: string,
): Promise<void> {
  const { conv } = await loadParticipant(db, userId, conversationId);
  const column =
    conv.sellerId === userId ? conversations.sellerLastReadId : conversations.buyerLastReadId;
  const key = conv.sellerId === userId ? "sellerLastReadId" : "buyerLastReadId";
  await db
    .update(conversations)
    .set({ [key]: lastMessageId })
    .where(
      and(
        eq(conversations.id, conv.id),
        sql`(${column} IS NULL OR ${column} < ${lastMessageId})`,
        sql`EXISTS (SELECT 1 FROM ${messages} WHERE ${messages.id} = ${lastMessageId} AND ${messages.conversationId} = ${conv.id})`,
      ),
    );
}

// ------------------------------------------------------------------- write

async function insertTextMessage(
  db: Db,
  jobs: Queue<JobMessage>,
  sender: UserRow,
  state: ConversationState,
  input: PostMessageInput,
  now: number,
): Promise<{ message: Message; replay: boolean }> {
  const { conv } = state;
  const replay = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conv.id),
        eq(messages.senderId, sender.id),
        eq(messages.clientId, input.clientId),
      ),
    )
    .get();
  if (replay) return { message: toMessageDto(replay, sender.id), replay: true };

  const recipientId = conv.sellerId === sender.id ? conv.buyerId : conv.sellerId;
  if (recipientId === null) throw new AppError("CONVERSATION_READ_ONLY");
  await assertNotBlocked(db, sender.id, recipientId);
  if (isReadOnly(state, now)) throw new AppError("CONVERSATION_READ_ONLY");

  const id = newMessageId(now);
  const readKey = conv.sellerId === sender.id ? "sellerLastReadId" : "buyerLastReadId";
  try {
    await db.batch([
      db.insert(messages).values({
        id,
        conversationId: conv.id,
        senderId: sender.id,
        kind: "text",
        body: input.body,
        clientId: input.clientId,
        createdAt: now,
      }),
      db
        .update(conversations)
        .set({ lastMessageAt: now, lastMessagePreview: preview(input.body), [readKey]: id })
        .where(eq(conversations.id, conv.id)),
    ]);
  } catch (error) {
    // A concurrent retry with the same clientId won the race: return its message.
    if (!isUniqueViolation(error)) throw error;
    return insertTextMessage(db, jobs, sender, state, input, now);
  }
  await notify(
    db,
    jobs,
    [
      {
        userId: recipientId,
        type: "message_received",
        data: { conversationId: conv.id, actorId: sender.id, workId: state.workId },
        push: true,
      },
    ],
    now,
  );
  const row = await db.select().from(messages).where(eq(messages.id, id)).get();
  if (!row) throw new Error("message insert returned no row");
  return { message: toMessageDto(row, sender.id), replay: false };
}

/** `POST /conversations/:id/messages` (FR-MSG-02, FR-MSG-03). */
export async function postMessage(
  db: Db,
  jobs: Queue<JobMessage>,
  sender: UserRow,
  conversationId: string,
  input: PostMessageInput,
  now: number,
): Promise<{ message: Message; replay: boolean }> {
  const row = await loadParticipant(db, sender.id, conversationId);
  return insertTextMessage(db, jobs, sender, stateOf(row), input, now);
}

/** FR-MSG-07: new conversations per UTC day (fewer for accounts under 24 hours old). */
async function assertConversationQuota(db: Db, user: UserRow, now: number): Promise<void> {
  const dayStart = dayBucket(now) * DAY_MS;
  const row = await db
    .select({ n: sql<number>`count(*)` })
    .from(conversations)
    .where(and(eq(conversations.buyerId, user.id), sql`${conversations.createdAt} >= ${dayStart}`))
    .get();
  const isNew = now - user.createdAt < NEW_ACCOUNT_HOURS * HOUR_MS;
  const limit = isNew ? NEW_CONVERSATIONS_PER_DAY_NEW_ACCOUNT : NEW_CONVERSATIONS_PER_DAY;
  if (Number(row?.n ?? 0) >= limit) throw new AppError("CONVERSATION_LIMIT");
}

/** `POST /conversations`: "Ask a question" on a listing (FR-MSG-01). */
export async function startConversation(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  buyer: UserRow,
  input: StartConversationInput,
  now: number,
): Promise<{ conversation: Conversation; message: Message }> {
  const copy = await db
    .select({ id: copies.id, ownerId: copies.ownerId, ownerStatus: users.status })
    .from(copies)
    .innerJoin(users, eq(users.id, copies.ownerId))
    .where(and(eq(copies.id, input.copyId), sql`${IS_LISTING}`))
    .get();
  if (copy?.ownerStatus !== "active") throw new AppError("LISTING_NOT_FOUND");
  if (copy.ownerId === buyer.id) throw new AppError("CANNOT_MESSAGE_SELF");
  if (await isBlockedEitherWay(db, buyer.id, copy.ownerId)) throw new AppError("BLOCKED");
  const existing = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.copyId, copy.id), eq(conversations.buyerId, buyer.id)))
    .get();
  if (!existing) await assertConversationQuota(db, buyer, now);
  const { id } = existing ?? (await ensureConversation(db, copy, buyer.id, now));
  const row = await loadParticipant(db, buyer.id, id);
  const { message } = await insertTextMessage(db, jobs, buyer, stateOf(row), input, now);
  const conversation = await getConversation(db, config, buyer.id, id, now);
  return { conversation, message };
}

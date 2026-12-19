/**
 * Offers and negotiations (SPEC.md FR-OFF-01 to 12, §2.5 offer state machine,
 * E-6.1 to E-6.12, §4.7.11).
 *
 * A negotiation is a chain of offer rows (rounds 1 to 4). Only the newest row
 * can be `pending`; a counter closes it as `countered` and opens the next.
 * Acceptance is one D1 batch whose first statement creates the trade only if
 * the offer is still pending and the copies are still available; every later
 * statement is guarded on that trade existing, so a lost race changes nothing
 * and exactly one trade can ever exist per copy (FR-OFF-10).
 */
import { and, desc, eq, gte, inArray, lte, ne, or, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";
import {
  NEW_ACCOUNT_DAILY_NEGOTIATIONS,
  NEW_ACCOUNT_HOURS,
  OFFER_EXPIRY_HOURS,
  OFFER_MAX_COUNTERS,
  OPEN_NEGOTIATIONS_MAX,
} from "../../../shared/constants.ts";
import { DAY_MS, dayBucket, HOUR_MS, toIso } from "../../../shared/dates.ts";
import type { OfferDeclineReason } from "../../../shared/enums.ts";
import { newId } from "../../../shared/ids.ts";
import { formatCents } from "../../../shared/money.ts";
import type {
  CopyBrief,
  CounterOfferInput,
  CreateOfferInput,
  Offer,
  OfferDetail,
  OfferListQuery,
} from "../../../shared/schemas/offers.ts";
import type { Trade } from "../../../shared/schemas/trades.ts";
import { runBatch } from "../../db/batch.ts";
import type { Db } from "../../db/client.ts";
import { copies, offers, trades, type UserRow, users, works } from "../../db/schema.ts";
import { inList, isUniqueViolation } from "../../db/sql.ts";
import type { AppConfig } from "../../env.ts";
import type { JobMessage } from "../../jobs/messages.ts";
import { AppError } from "../../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../../lib/pagination.ts";
import { assertNotBlocked, isBlockedEitherWay } from "../blocks.ts";
import { toWorkDto } from "../catalog/works-repo.ts";
import {
  ensureConversation,
  guardedSystemMessageStatements,
  systemMessageStatements,
} from "../messaging.ts";
import {
  guardedNotificationStatement,
  type NewNotification,
  notificationStatements,
  pushesForInserted,
  queueJobs,
} from "../notifications.ts";
import { loadUsersPublic } from "../profile.ts";
import { getTrade } from "./trades.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;
export type OfferRow = typeof offers.$inferSelect;

export const OFFER_EXPIRY_MS = OFFER_EXPIRY_HOURS * HOUR_MS;
const EXPIRE_BATCH = 25;

const money = (cents: number | null) => (cents === null ? "" : formatCents(cents, "Free"));
const handleOf = (user: Pick<UserRow, "handle">) => `@${user.handle ?? "former_member"}`;

// ------------------------------------------------------------------- DTOs

/** Copy briefs for many copy IDs (one query, any number of IDs). */
export async function loadCopyBriefs(
  db: Db,
  config: CoversConfig,
  ids: readonly (string | null)[],
): Promise<Map<string, CopyBrief>> {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ copy: copies, work: works })
    .from(copies)
    .innerJoin(works, eq(works.id, copies.workId))
    .where(inList(copies.id, unique));
  return new Map(
    rows.map((row) => [
      row.copy.id,
      {
        id: row.copy.id,
        work: toWorkDto(config, row.work),
        condition: row.copy.condition,
        askingPriceCents: row.copy.askingPriceCents,
      },
    ]),
  );
}

function isOpen(row: OfferRow, now: number): boolean {
  return row.status === "pending" && row.expiresAt > now;
}

export async function toOfferDtos(
  db: Db,
  config: CoversConfig,
  rows: readonly OfferRow[],
  viewerId: string,
  now: number,
): Promise<Offer[]> {
  if (rows.length === 0) return [];
  const accepted = rows.filter((row) => row.status === "accepted").map((row) => row.id);
  const [briefs, people, tradeRows] = await Promise.all([
    loadCopyBriefs(
      db,
      config,
      rows.flatMap((row) => [row.copyId, row.swapCopyId]),
    ),
    loadUsersPublic(
      db,
      rows.flatMap((row) => [row.buyerId, row.sellerId]),
    ),
    accepted.length
      ? db
          .select({ id: trades.id, offerId: trades.offerId })
          .from(trades)
          .where(inList(trades.offerId, accepted))
      : Promise.resolve([]),
  ]);
  const tradeOf = new Map(tradeRows.map((row) => [row.offerId, row.id]));
  return rows.flatMap((row) => {
    const copy = briefs.get(row.copyId);
    if (!copy) return [];
    const open = isOpen(row, now);
    return [
      {
        id: row.id,
        negotiationId: row.negotiationId,
        round: row.round as Offer["round"],
        copy,
        buyer: people(row.buyerId),
        seller: people(row.sellerId),
        proposerId: row.proposerId,
        recipientId: row.recipientId,
        kind: row.kind,
        amountCents: row.amountCents,
        currency: "CAD",
        swapCopy: row.swapCopyId ? (briefs.get(row.swapCopyId) ?? null) : null,
        message: row.message,
        status: row.status,
        declineReason: row.declineReason,
        expiresAt: toIso(row.expiresAt),
        createdAt: toIso(row.createdAt),
        conversationId: row.conversationId,
        tradeId: tradeOf.get(row.id) ?? null,
        canRespond: open && row.recipientId === viewerId,
        canWithdraw: open && row.proposerId === viewerId,
        countersRemaining:
          row.kind === "swap" ? 0 : Math.max(0, OFFER_MAX_COUNTERS - (row.round - 1)),
      },
    ];
  });
}

async function participantOffer(db: Db, userId: string, offerId: string): Promise<OfferRow> {
  const row = await db
    .select()
    .from(offers)
    .where(and(eq(offers.id, offerId), or(eq(offers.buyerId, userId), eq(offers.sellerId, userId))))
    .get();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

async function oneOffer(
  db: Db,
  config: CoversConfig,
  row: OfferRow,
  viewerId: string,
  now: number,
): Promise<Offer> {
  const [dto] = await toOfferDtos(db, config, [row], viewerId, now);
  if (!dto) throw new AppError("NOT_FOUND");
  return dto;
}

// ------------------------------------------------------------------- read

const listCursor = z.object({ t: z.number().int(), id: z.string() });

/**
 * `GET /offers`: the latest row of each negotiation. Pending rows are always
 * latest; a closed negotiation's latest row is never `countered`.
 */
export async function listOffers(
  db: Db,
  config: CoversConfig,
  userId: string,
  query: OfferListQuery,
  now: number,
): Promise<Page<Offer>> {
  const filters: (SQL | undefined)[] = [];
  if (query.box === "needs_reply") {
    filters.push(eq(offers.recipientId, userId), eq(offers.status, "pending"));
  } else if (query.box === "sent") {
    filters.push(eq(offers.proposerId, userId), eq(offers.status, "pending"));
  } else {
    filters.push(
      or(eq(offers.buyerId, userId), eq(offers.sellerId, userId)),
      inArray(offers.status, ["accepted", "declined", "withdrawn", "expired", "superseded"]),
    );
  }
  if (query.cursor) {
    const c = decodeCursor(listCursor, query.cursor);
    filters.push(sql`(${offers.createdAt}, ${offers.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await db
    .select()
    .from(offers)
    .where(and(...filters))
    .orderBy(desc(offers.createdAt), desc(offers.id))
    .limit(query.limit + 1);
  const page = toPage(
    rows,
    query.limit,
    (row) => row,
    (row) => ({ t: row.createdAt, id: row.id }),
  );
  return {
    items: await toOfferDtos(db, config, page.items, userId, now),
    nextCursor: page.nextCursor,
  };
}

/** `GET /offers/:id`: the offer and its negotiation, rounds ascending. */
export async function getOffer(
  db: Db,
  config: CoversConfig,
  userId: string,
  offerId: string,
  now: number,
): Promise<OfferDetail> {
  const row = await participantOffer(db, userId, offerId);
  const chain = await db
    .select()
    .from(offers)
    .where(eq(offers.negotiationId, row.negotiationId))
    .orderBy(offers.round);
  const dtos = await toOfferDtos(db, config, chain, userId, now);
  const offer = dtos.find((dto) => dto.id === row.id);
  if (!offer) throw new AppError("NOT_FOUND");
  return { offer, history: dtos };
}

/** Pending offers on one copy (copy detail `openOffers`). */
export async function openOffersForCopy(
  db: Db,
  config: CoversConfig,
  ownerId: string,
  copyId: string,
  now: number,
): Promise<Offer[]> {
  const rows = await db
    .select()
    .from(offers)
    .where(and(eq(offers.copyId, copyId), eq(offers.status, "pending")))
    .orderBy(desc(offers.createdAt));
  return toOfferDtos(db, config, rows, ownerId, now);
}

// ------------------------------------------------------------------- create

/** FR-OFF-03, 04, 12 limits for a buyer starting a negotiation. */
async function assertCanStartNegotiation(
  db: Db,
  buyer: UserRow,
  copyId: string,
  now: number,
): Promise<void> {
  const dayStart = dayBucket(now) * DAY_MS;
  const [onCopy, open, today] = await db.batch([
    db
      .select({ id: offers.id })
      .from(offers)
      .where(
        and(eq(offers.copyId, copyId), eq(offers.buyerId, buyer.id), eq(offers.status, "pending")),
      ),
    db
      .select({ n: sql<number>`count(*)` })
      .from(offers)
      .where(and(eq(offers.buyerId, buyer.id), eq(offers.status, "pending"))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(offers)
      .where(
        and(eq(offers.buyerId, buyer.id), eq(offers.round, 1), gte(offers.createdAt, dayStart)),
      ),
  ]);
  if (onCopy.length > 0) throw new AppError("OFFER_ALREADY_OPEN");
  if (Number(open[0]?.n ?? 0) >= OPEN_NEGOTIATIONS_MAX) throw new AppError("OFFER_LIMIT");
  const isNew = now - buyer.createdAt < NEW_ACCOUNT_HOURS * HOUR_MS;
  if (isNew && Number(today[0]?.n ?? 0) >= NEW_ACCOUNT_DAILY_NEGOTIATIONS)
    throw new AppError("NEW_ACCOUNT_LIMIT");
}

/** `POST /offers` (FR-OFF-01 to 04, 11, 12; E-6.11, E-6.12). */
export async function createOffer(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  buyer: UserRow,
  input: CreateOfferInput,
  now: number,
): Promise<Offer> {
  const copy = await db
    .select({ copy: copies, title: works.title, ownerStatus: users.status })
    .from(copies)
    .innerJoin(users, eq(users.id, copies.ownerId))
    .innerJoin(works, eq(works.id, copies.workId))
    .where(eq(copies.id, input.copyId))
    .get();
  const listing =
    copy?.ownerStatus === "active" &&
    copy.copy.availability === "available" &&
    copy.copy.visibility !== "private";
  if (!copy || !listing) throw new AppError("LISTING_NOT_FOUND");
  const sellerId = copy.copy.ownerId;
  if (sellerId === buyer.id) throw new AppError("CANNOT_OFFER_OWN_COPY");
  if (await isBlockedEitherWay(db, buyer.id, sellerId)) throw new AppError("BLOCKED");
  await assertCanStartNegotiation(db, buyer, copy.copy.id, now);

  let swapTitle: string | null = null;
  if (input.kind === "swap" && input.swapCopyId) {
    const swap = await db
      .select({ ownerId: copies.ownerId, availability: copies.availability, title: works.title })
      .from(copies)
      .innerJoin(works, eq(works.id, copies.workId))
      .where(eq(copies.id, input.swapCopyId))
      .get();
    if (swap?.ownerId !== buyer.id || swap.availability !== "available")
      throw new AppError("SWAP_COPY_INVALID");
    swapTitle = swap.title;
  }

  const conversation = await ensureConversation(db, copy.copy, buyer.id, now);
  const id = newId("off", now);
  const amountCents = input.kind === "cash" ? (input.amountCents ?? null) : null;
  const notice = notificationStatements(
    db,
    [
      {
        userId: sellerId,
        type: "offer_received",
        data: {
          offerId: id,
          workId: copy.copy.workId,
          actorId: buyer.id,
          amountCents,
          swap: input.kind === "swap",
        },
        push: true,
      },
    ],
    now,
  );
  const summary =
    input.kind === "swap"
      ? `${handleOf(buyer)} offered a swap for ${swapTitle ?? "one of their books"}.`
      : `${handleOf(buyer)} offered ${money(amountCents)}.`;
  try {
    await runBatch(db, [
      db.insert(offers).values({
        id,
        negotiationId: id,
        copyId: copy.copy.id,
        buyerId: buyer.id,
        sellerId,
        proposerId: buyer.id,
        recipientId: sellerId,
        round: 1,
        kind: input.kind,
        amountCents,
        swapCopyId: input.kind === "swap" ? (input.swapCopyId ?? null) : null,
        message: input.message ? input.message : null,
        conversationId: conversation.id,
        expiresAt: now + OFFER_EXPIRY_MS,
        createdAt: now,
        updatedAt: now,
      }),
      ...systemMessageStatements(db, conversation.id, "offer_created", summary, now),
      ...notice.statements,
    ]);
  } catch (error) {
    // uq_offers_pending_per_buyer: a concurrent request opened the negotiation first.
    if (isUniqueViolation(error)) throw new AppError("OFFER_ALREADY_OPEN");
    throw error;
  }
  await queueJobs(jobs, notice.pushes);
  const row = await db.select().from(offers).where(eq(offers.id, id)).get();
  if (!row) throw new Error("offer insert returned no row");
  return oneOffer(db, config, row, buyer.id, now);
}

// ------------------------------------------------------------------- respond

async function pendingForRecipient(
  db: Db,
  user: UserRow,
  offerId: string,
  now: number,
): Promise<OfferRow> {
  const row = await participantOffer(db, user.id, offerId);
  if (row.recipientId !== user.id) throw new AppError("NOT_RECIPIENT");
  if (!isOpen(row, now)) throw new AppError("OFFER_NOT_PENDING");
  return row;
}

async function workTitle(db: Db, copyId: string): Promise<{ workId: string; title: string }> {
  const row = await db
    .select({ workId: works.id, title: works.title })
    .from(copies)
    .innerJoin(works, eq(works.id, copies.workId))
    .where(eq(copies.id, copyId))
    .get();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** `POST /offers/:id/accept` (FR-OFF-10, E-6.4): one atomic batch, at most one trade per copy. */
export async function acceptOffer(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  offerId: string,
  now: number,
): Promise<{ offer: Offer; trade: Trade }> {
  const offer = await pendingForRecipient(db, user, offerId, now);
  if (offer.proposerId) await assertNotBlocked(db, user.id, offer.proposerId);
  const copyIds = [offer.copyId, ...(offer.swapCopyId ? [offer.swapCopyId] : [])];
  const { workId } = await workTitle(db, offer.copyId);
  // Offers that this acceptance closes, read up front for their notifications.
  const affected = await db
    .select()
    .from(offers)
    .where(
      and(
        eq(offers.status, "pending"),
        ne(offers.id, offer.id),
        or(inArray(offers.copyId, copyIds), inArray(offers.swapCopyId, copyIds)),
      ),
    );

  const tradeId = newId("trd", now);
  const tradeExists = sql`EXISTS (SELECT 1 FROM trades WHERE id = ${tradeId})`;
  const notices = [
    ...(offer.proposerId
      ? [
          guardedNotificationStatement(
            db,
            {
              userId: offer.proposerId,
              type: "offer_accepted",
              data: { tradeId, workId, actorId: user.id, offerId: offer.id },
              push: true,
            },
            tradeExists,
            now,
          ),
        ]
      : []),
    ...affected.flatMap((other) => {
      const superseded = copyIds.includes(other.copyId);
      // Superseded: tell the other buyer. A swap copy that is now reserved: tell its seller.
      const recipient = superseded ? other.buyerId : other.sellerId;
      if (!recipient) return [];
      const status = superseded ? "superseded" : "declined";
      return [
        guardedNotificationStatement(
          db,
          {
            userId: recipient,
            type: superseded ? "offer_superseded" : "offer_declined",
            data: {
              offerId: other.id,
              workId: superseded ? workId : undefined,
              actorId: superseded ? undefined : (other.buyerId ?? undefined),
            },
            push: true,
          },
          sql`${tradeExists} AND EXISTS (SELECT 1 FROM offers WHERE id = ${other.id} AND status = ${status} AND responded_at = ${now})`,
          now,
        ),
      ];
    }),
  ];
  const conversationMessages = [
    ...(offer.conversationId
      ? guardedSystemMessageStatements(
          db,
          offer.conversationId,
          "offer_accepted",
          `${handleOf(user)} accepted the offer. Arrange a meetup in a public place.`,
          now,
          tradeExists,
        )
      : []),
    ...affected.flatMap((other) =>
      other.conversationId && copyIds.includes(other.copyId)
        ? guardedSystemMessageStatements(
            db,
            other.conversationId,
            "offer_superseded",
            "The seller accepted another offer.",
            now,
            sql`${tradeExists} AND EXISTS (SELECT 1 FROM offers WHERE id = ${other.id} AND status = 'superseded' AND responded_at = ${now})`,
          )
        : [],
    ),
  ];

  await runBatch(db, [
    db.run(sql`INSERT INTO trades (id, offer_id, copy_id, swap_copy_id, seller_id, buyer_id, kind, amount_cents, status, conversation_id, accepted_at, created_at, updated_at)
      SELECT ${tradeId}, o.id, o.copy_id, o.swap_copy_id, o.seller_id, o.buyer_id, o.kind, o.amount_cents, 'arranging', o.conversation_id, ${now}, ${now}, ${now}
      FROM offers o
      WHERE o.id = ${offer.id} AND o.status = 'pending' AND o.expires_at > ${now}
        AND EXISTS (SELECT 1 FROM copies c WHERE c.id = o.copy_id AND c.availability = 'available' AND c.visibility <> 'private')
        AND (o.swap_copy_id IS NULL OR EXISTS (SELECT 1 FROM copies s WHERE s.id = o.swap_copy_id AND s.availability = 'available'))`),
    db
      .update(offers)
      .set({ status: "accepted", respondedAt: now, updatedAt: now })
      .where(and(eq(offers.id, offer.id), tradeExists)),
    db
      .update(copies)
      .set({ availability: "reserved", updatedAt: now })
      .where(and(inList(copies.id, copyIds), tradeExists)),
    db
      .update(offers)
      .set({ status: "superseded", respondedAt: now, updatedAt: now })
      .where(and(eq(offers.status, "pending"), inList(offers.copyId, copyIds), tradeExists)),
    db
      .update(offers)
      .set({ status: "declined", declineReason: "unavailable", respondedAt: now, updatedAt: now })
      .where(and(eq(offers.status, "pending"), inList(offers.swapCopyId, copyIds), tradeExists)),
    ...notices.map((n) => n.statement),
    ...conversationMessages,
  ]);

  const created = await db
    .select({ id: trades.id })
    .from(trades)
    .where(eq(trades.id, tradeId))
    .get();
  if (!created) {
    const latest = await participantOffer(db, user.id, offer.id);
    throw new AppError(isOpen(latest, now) ? "COPY_UNAVAILABLE" : "OFFER_NOT_PENDING");
  }
  await queueJobs(jobs, await pushesForInserted(db, notices));
  const accepted = await participantOffer(db, user.id, offer.id);
  return {
    offer: await oneOffer(db, config, accepted, user.id, now),
    trade: await getTrade(db, config, user.id, tradeId, now),
  };
}

/** `POST /offers/:id/decline` (FR-OFF-05). */
export async function declineOffer(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  offerId: string,
  reason: OfferDeclineReason | undefined,
  now: number,
): Promise<Offer> {
  const offer = await pendingForRecipient(db, user, offerId, now);
  const [updated] = await db
    .update(offers)
    .set({ status: "declined", declineReason: reason ?? null, respondedAt: now, updatedAt: now })
    .where(and(eq(offers.id, offer.id), eq(offers.status, "pending")))
    .returning();
  if (!updated) throw new AppError("OFFER_NOT_PENDING");
  const { workId } = await workTitle(db, offer.copyId);
  const notice = notificationStatements(
    db,
    offer.proposerId
      ? [
          {
            userId: offer.proposerId,
            type: "offer_declined",
            data: { offerId: offer.id, workId, actorId: user.id },
            push: true,
          },
        ]
      : [],
    now,
  );
  await runBatch(db, [
    ...notice.statements,
    ...(offer.conversationId
      ? systemMessageStatements(
          db,
          offer.conversationId,
          "offer_declined",
          `${handleOf(user)} declined the offer.`,
          now,
        )
      : []),
  ]);
  await queueJobs(jobs, notice.pushes);
  return oneOffer(db, config, updated, user.id, now);
}

/** `POST /offers/:id/counter` (FR-OFF-05 to 08, E-6.2). */
export async function counterOffer(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  offerId: string,
  input: CounterOfferInput,
  now: number,
): Promise<Offer> {
  const offer = await pendingForRecipient(db, user, offerId, now);
  if (offer.kind === "swap") throw new AppError("SWAP_NOT_COUNTERABLE");
  if (offer.proposerId) await assertNotBlocked(db, user.id, offer.proposerId);
  if (offer.round >= OFFER_MAX_COUNTERS + 1) throw new AppError("OFFER_COUNTER_LIMIT");
  if (input.amountCents === offer.amountCents) throw new AppError("AMOUNT_UNCHANGED");
  const recipientId = offer.proposerId;
  if (!recipientId) throw new AppError("OFFER_NOT_PENDING");
  const { workId } = await workTitle(db, offer.copyId);

  const id = newId("off", now);
  const countered = sql`EXISTS (SELECT 1 FROM offers WHERE id = ${offer.id} AND status = 'countered' AND responded_at = ${now})`;
  const notice = guardedNotificationStatement(
    db,
    {
      userId: recipientId,
      type: "offer_countered",
      data: { offerId: id, workId, actorId: user.id, amountCents: input.amountCents },
      push: true,
    },
    countered,
    now,
  );
  await runBatch(db, [
    db
      .update(offers)
      .set({ status: "countered", respondedAt: now, updatedAt: now })
      .where(and(eq(offers.id, offer.id), eq(offers.status, "pending"))),
    db.run(sql`INSERT INTO offers (id, negotiation_id, copy_id, buyer_id, seller_id, proposer_id, recipient_id, round, kind, amount_cents, message, status, conversation_id, expires_at, created_at, updated_at)
      SELECT ${id}, negotiation_id, copy_id, buyer_id, seller_id, ${user.id}, ${recipientId}, round + 1, 'cash', ${input.amountCents}, ${input.message ? input.message : null}, 'pending', conversation_id, ${now + OFFER_EXPIRY_MS}, ${now}, ${now}
      FROM offers WHERE id = ${offer.id} AND ${countered}`),
    notice.statement,
    ...(offer.conversationId
      ? guardedSystemMessageStatements(
          db,
          offer.conversationId,
          "offer_countered",
          `${handleOf(user)} countered with ${money(input.amountCents)}.`,
          now,
          countered,
        )
      : []),
  ]);
  const created = await db.select().from(offers).where(eq(offers.id, id)).get();
  if (!created) throw new AppError("OFFER_NOT_PENDING");
  await queueJobs(jobs, await pushesForInserted(db, [notice]));
  return oneOffer(db, config, created, user.id, now);
}

/** `POST /offers/:id/withdraw` (FR-OFF-09, E-6.3). */
export async function withdrawOffer(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  offerId: string,
  now: number,
): Promise<Offer> {
  const offer = await participantOffer(db, user.id, offerId);
  if (offer.proposerId !== user.id) throw new AppError("NOT_PROPOSER");
  if (!isOpen(offer, now)) throw new AppError("OFFER_NOT_PENDING");
  const [updated] = await db
    .update(offers)
    .set({ status: "withdrawn", respondedAt: now, updatedAt: now })
    .where(and(eq(offers.id, offer.id), eq(offers.status, "pending")))
    .returning();
  if (!updated) throw new AppError("OFFER_NOT_PENDING");
  // E-6.3: the other party learns of it in the conversation (no catalogue type exists).
  if (offer.conversationId)
    await runBatch(
      db,
      systemMessageStatements(
        db,
        offer.conversationId,
        "offer_withdrawn",
        `${handleOf(user)} withdrew the offer.`,
        now,
      ),
    );
  return oneOffer(db, config, updated, user.id, now);
}

// ------------------------------------------------------------------- closing

/**
 * E-6.6, E-6.10, E-7.2: statements that decline every pending offer on, or
 * offering, the given copies (reason `unavailable`), with notifications for
 * the party that didn't cause it. Run them in the caller's batch.
 */
export async function closeOffersStatements(
  db: Db,
  copyIds: readonly string[],
  actorId: string,
  now: number,
): Promise<{ statements: BatchItem<"sqlite">[]; pushes: JobMessage[] }> {
  if (copyIds.length === 0) return { statements: [], pushes: [] };
  const touches = or(
    inArray(offers.copyId, [...copyIds]),
    inArray(offers.swapCopyId, [...copyIds]),
  );
  const open = await db
    .select({ offer: offers, workId: copies.workId })
    .from(offers)
    .innerJoin(copies, eq(copies.id, offers.copyId))
    .where(and(eq(offers.status, "pending"), touches));
  const items: NewNotification[] = open.flatMap(({ offer, workId }) => {
    const other = offer.buyerId === actorId ? offer.sellerId : offer.buyerId;
    return other
      ? [
          {
            userId: other,
            type: "offer_declined" as const,
            data: { offerId: offer.id, workId, actorId },
            push: true,
          },
        ]
      : [];
  });
  const notice = notificationStatements(db, items, now);
  return {
    statements: [
      db
        .update(offers)
        .set({ status: "declined", declineReason: "unavailable", respondedAt: now, updatedAt: now })
        .where(and(eq(offers.status, "pending"), touches)),
      ...notice.statements,
    ],
    pushes: notice.pushes,
  };
}

// ------------------------------------------------------------------- expiry

/** Every 15 minutes (E-6.1): pending offers past `expires_at` become `expired`. */
export async function expireOffers(db: Db, now: number): Promise<number> {
  const due = await db
    .select({ offer: offers, workId: copies.workId })
    .from(offers)
    .innerJoin(copies, eq(copies.id, offers.copyId))
    .where(and(eq(offers.status, "pending"), lte(offers.expiresAt, now)))
    .limit(200);
  for (let i = 0; i < due.length; i += EXPIRE_BATCH) {
    const chunk = due.slice(i, i + EXPIRE_BATCH);
    const items: NewNotification[] = chunk.flatMap(({ offer, workId }) =>
      [offer.buyerId, offer.sellerId].flatMap((userId) =>
        userId
          ? [
              {
                userId,
                type: "offer_expired" as const,
                data: { offerId: offer.id, workId },
                push: false,
              },
            ]
          : [],
      ),
    );
    await runBatch(db, [
      db
        .update(offers)
        .set({ status: "expired", updatedAt: now })
        .where(
          and(
            eq(offers.status, "pending"),
            inArray(
              offers.id,
              chunk.map(({ offer }) => offer.id),
            ),
          ),
        ),
      ...notificationStatements(db, items, now).statements,
      ...chunk.flatMap(({ offer }) =>
        offer.conversationId
          ? systemMessageStatements(
              db,
              offer.conversationId,
              "offer_expired",
              "The offer expired after 72 hours.",
              now,
            )
          : [],
      ),
    ]);
  }
  return due.length;
}

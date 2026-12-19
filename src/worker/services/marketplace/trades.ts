/**
 * Trades and reviews (SPEC.md FR-TRD-01 to 06, §2.5 trade state machine,
 * E-6.7 to E-6.9, FR-WANT-07, §4.7.12).
 *
 * Every transition is one D1 batch: the first statement moves the trade only
 * if it is still `arranging`, and every side effect is guarded on that move,
 * so repeated or concurrent requests apply each transition exactly once.
 */
import { and, desc, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";
import {
  REVIEW_EDIT_HOURS,
  REVIEW_WINDOW_DAYS,
  TRADE_AUTOCOMPLETE_DAYS,
  TRADE_UNCONFIRMED_DAYS,
} from "../../../shared/constants.ts";
import { DAY_MS, HOUR_MS, toIso } from "../../../shared/dates.ts";
import type { TradeCancelReason } from "../../../shared/enums.ts";
import { newId } from "../../../shared/ids.ts";
import type {
  CreateReviewInput,
  PatchReviewInput,
  Review,
  Trade,
  TradeListQuery,
} from "../../../shared/schemas/trades.ts";
import { runBatch } from "../../db/batch.ts";
import type { Db } from "../../db/client.ts";
import { copies, reviews, trades, type UserRow } from "../../db/schema.ts";
import { inList, isUniqueViolation } from "../../db/sql.ts";
import type { AppConfig } from "../../env.ts";
import type { JobMessage } from "../../jobs/messages.ts";
import { AppError } from "../../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../../lib/pagination.ts";
import { CONVERSATION_GRACE_MS, guardedSystemMessageStatements } from "../messaging.ts";
import {
  guardedNotificationStatement,
  notificationStatements,
  pushesForInserted,
  queueJobs,
} from "../notifications.ts";
import { loadUsersPublic } from "../profile.ts";
import { loadCopyBriefs } from "./offers.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;
export type TradeRow = typeof trades.$inferSelect;
type ReviewRow = typeof reviews.$inferSelect;
type Statement = BatchItem<"sqlite">;

const REVIEW_WINDOW_MS = REVIEW_WINDOW_DAYS * DAY_MS;
const REVIEW_EDIT_MS = REVIEW_EDIT_HOURS * HOUR_MS;
const AUTOCOMPLETE_MS = TRADE_AUTOCOMPLETE_DAYS * DAY_MS;
const UNCONFIRMED_MS = TRADE_UNCONFIRMED_DAYS * DAY_MS;
/** E-6.8: reminders 3 and 7 days after the first confirmation. */
const REMINDER_DAYS = [3, 7] as const;
/**
 * Transitions per morning run, to stay inside the free plan's per-invocation limits.
 * shortcut: a backlog over this size drains over following days, raise it or queue jobs when daily trade volume nears it.
 */
const HOUSEKEEPING_MAX_ACTIONS = 25;

// ------------------------------------------------------------------- DTOs

function toReviewDto(
  row: ReviewRow,
  reviewer: ReturnType<Awaited<ReturnType<typeof loadUsersPublic>>>,
  viewerId: string | null,
  now: number,
): Review {
  const editableUntil = row.createdAt + REVIEW_EDIT_MS;
  return {
    id: row.id,
    tradeId: row.tradeId,
    reviewer,
    rating: row.rating as Review["rating"],
    comment: row.comment,
    createdAt: toIso(row.createdAt),
    editableUntil: viewerId === row.reviewerId && editableUntil > now ? toIso(editableUntil) : null,
  };
}

function firstConfirmation(row: TradeRow): number | null {
  const times = [row.sellerConfirmedAt, row.buyerConfirmedAt].filter(
    (t): t is number => t !== null,
  );
  return times.length ? Math.min(...times) : null;
}

export async function toTradeDtos(
  db: Db,
  config: CoversConfig,
  rows: readonly TradeRow[],
  viewerId: string,
  now: number,
): Promise<Trade[]> {
  if (rows.length === 0) return [];
  const [briefs, people, mine] = await Promise.all([
    loadCopyBriefs(
      db,
      config,
      rows.flatMap((row) => [row.copyId, row.swapCopyId]),
    ),
    loadUsersPublic(db, [...rows.flatMap((row) => [row.buyerId, row.sellerId]), viewerId]),
    db
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.reviewerId, viewerId),
          isNull(reviews.removedAt),
          inList(
            reviews.tradeId,
            rows.map((row) => row.id),
          ),
        ),
      ),
  ]);
  const myReviewOf = new Map(mine.map((row) => [row.tradeId, row]));
  return rows.flatMap((row) => {
    const copy = briefs.get(row.copyId);
    if (!copy) return [];
    const myRole = row.sellerId === viewerId ? "seller" : "buyer";
    const myConfirmed = myRole === "seller" ? row.sellerConfirmedAt : row.buyerConfirmedAt;
    const counterpart = myRole === "seller" ? row.buyerId : row.sellerId;
    const review = myReviewOf.get(row.id);
    const arranging = row.status === "arranging";
    return [
      {
        id: row.id,
        offerId: row.offerId,
        kind: row.kind,
        amountCents: row.amountCents,
        currency: "CAD",
        copy,
        swapCopy: row.swapCopyId ? (briefs.get(row.swapCopyId) ?? null) : null,
        seller: people(row.sellerId),
        buyer: people(row.buyerId),
        myRole,
        status: row.status,
        sellerConfirmedAt: row.sellerConfirmedAt === null ? null : toIso(row.sellerConfirmedAt),
        buyerConfirmedAt: row.buyerConfirmedAt === null ? null : toIso(row.buyerConfirmedAt),
        acceptedAt: toIso(row.acceptedAt),
        completedAt: row.completedAt === null ? null : toIso(row.completedAt),
        cancelReason: row.cancelReason,
        conversationId: row.conversationId,
        canConfirm: arranging && myConfirmed === null,
        canCancel: arranging,
        canReview:
          row.status === "completed" &&
          row.completedAt !== null &&
          now < row.completedAt + REVIEW_WINDOW_MS &&
          counterpart !== null &&
          review === undefined,
        myReview: review ? toReviewDto(review, people(viewerId), viewerId, now) : null,
      },
    ];
  });
}

async function participantTrade(db: Db, userId: string, tradeId: string): Promise<TradeRow> {
  const row = await db
    .select()
    .from(trades)
    .where(and(eq(trades.id, tradeId), or(eq(trades.sellerId, userId), eq(trades.buyerId, userId))))
    .get();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

export async function getTrade(
  db: Db,
  config: CoversConfig,
  userId: string,
  tradeId: string,
  now: number,
): Promise<Trade> {
  const row = await participantTrade(db, userId, tradeId);
  const [dto] = await toTradeDtos(db, config, [row], userId, now);
  if (!dto) throw new AppError("NOT_FOUND");
  return dto;
}

const listCursor = z.object({ t: z.number().int(), id: z.string() });

/** `GET /trades`; `closed` means cancelled or unconfirmed. */
export async function listTrades(
  db: Db,
  config: CoversConfig,
  userId: string,
  query: TradeListQuery,
  now: number,
): Promise<Page<Trade>> {
  const filters: (SQL | undefined)[] = [
    or(eq(trades.sellerId, userId), eq(trades.buyerId, userId)),
    query.status === "closed"
      ? sql`${trades.status} IN ('cancelled', 'unconfirmed')`
      : eq(trades.status, query.status),
  ];
  if (query.cursor) {
    const c = decodeCursor(listCursor, query.cursor);
    filters.push(sql`(${trades.createdAt}, ${trades.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await db
    .select()
    .from(trades)
    .where(and(...filters))
    .orderBy(desc(trades.createdAt), desc(trades.id))
    .limit(query.limit + 1);
  const page = toPage(
    rows,
    query.limit,
    (row) => row,
    (row) => ({ t: row.createdAt, id: row.id }),
  );
  return {
    items: await toTradeDtos(db, config, page.items, userId, now),
    nextCursor: page.nextCursor,
  };
}

// ------------------------------------------------------------------- transitions

async function workIdsOf(db: Db, row: TradeRow) {
  const ids = [row.copyId, ...(row.swapCopyId ? [row.swapCopyId] : [])];
  const found = await db
    .select({ id: copies.id, workId: copies.workId })
    .from(copies)
    .where(inList(copies.id, ids));
  const byId = new Map(found.map((c) => [c.id, c.workId]));
  return {
    copyWorkId: byId.get(row.copyId) ?? "",
    swapWorkId: row.swapCopyId ? (byId.get(row.swapCopyId) ?? null) : null,
  };
}

/** A copy of `sourceCopyId`'s work and edition for `receiverId`, if they opted in (FR-TRD-03). */
function receivedCopyStatement(
  db: Db,
  tradeId: string,
  receiverColumn: "buyer_id" | "seller_id",
  optInColumn: "buyer_add_to_shelf" | "seller_add_to_shelf",
  sourceColumn: "copy_id" | "swap_copy_id",
  done: SQL,
  now: number,
) {
  return db.run(sql`INSERT INTO copies (id, owner_id, work_id, edition_id, owner_fsa, visibility, availability, added_via, created_at, updated_at)
    SELECT ${newId("cpy", now)}, u.id, c.work_id, c.edition_id, u.fsa, 'private', 'available', 'trade', ${now}, ${now}
    FROM trades t
    JOIN copies c ON c.id = t.${sql.raw(sourceColumn)}
    JOIN users u ON u.id = t.${sql.raw(receiverColumn)}
    WHERE t.id = ${tradeId} AND t.${sql.raw(optInColumn)} = 1 AND u.status = 'active' AND u.fsa IS NOT NULL AND ${done}`);
}

function fulfilWantedStatement(
  db: Db,
  userId: string | null,
  workId: string | null,
  done: SQL,
  now: number,
) {
  if (!userId || !workId) return null;
  return db.run(
    sql`UPDATE wanted_items SET status = 'fulfilled', fulfilled_at = ${now}, updated_at = ${now} WHERE user_id = ${userId} AND work_id = ${workId} AND status = 'active' AND ${done}`,
  );
}

function bumpTradesCompleted(db: Db, userId: string | null, done: SQL, now: number) {
  if (!userId) return null;
  return db.run(sql`INSERT INTO user_stats (user_id, trades_completed, computed_at) SELECT ${userId}, 1, ${now} WHERE ${done}
    ON CONFLICT (user_id) DO UPDATE SET trades_completed = trades_completed + 1`);
}

/**
 * FR-TRD-03 completion, guarded on `condition` (evaluated against the trades
 * row): copies sold or traded, received copies added to shelves, wanted entries
 * fulfilled (FR-WANT-07), stats, notifications and the conversation grace period.
 */
async function completeTrade(
  db: Db,
  jobs: Queue<JobMessage>,
  row: TradeRow,
  condition: SQL,
  now: number,
): Promise<boolean> {
  const done = sql`EXISTS (SELECT 1 FROM trades WHERE id = ${row.id} AND status = 'completed' AND completed_at = ${now})`;
  const { copyWorkId, swapWorkId } = await workIdsOf(db, row);
  const notices = [row.sellerId, row.buyerId].flatMap((userId) =>
    userId
      ? [
          guardedNotificationStatement(
            db,
            {
              userId,
              type: "trade_completed",
              data: {
                tradeId: row.id,
                workId: copyWorkId,
                actorId: (userId === row.sellerId ? row.buyerId : row.sellerId) ?? undefined,
              },
              push: true,
            },
            done,
            now,
          ),
        ]
      : [],
  );
  const statements: (Statement | null)[] = [
    db.run(sql`UPDATE trades SET status = 'completed', completed_at = ${now}, closed_at = ${now}, updated_at = ${now}
      WHERE id = ${row.id} AND status = 'arranging' AND ${condition}`),
    db.run(
      sql`UPDATE copies SET availability = ${row.kind === "cash" ? "sold" : "traded"}, updated_at = ${now} WHERE id = ${row.copyId} AND ${done}`,
    ),
    row.swapCopyId
      ? db.run(
          sql`UPDATE copies SET availability = 'traded', updated_at = ${now} WHERE id = ${row.swapCopyId} AND ${done}`,
        )
      : null,
    receivedCopyStatement(db, row.id, "buyer_id", "buyer_add_to_shelf", "copy_id", done, now),
    // FR-CREST-07: both shelves changed.
    db.run(
      sql`UPDATE users SET crest_dirty = 1 WHERE ${inList(
        sql.raw("id"),
        [row.sellerId, row.buyerId].filter((id): id is string => id !== null),
      )} AND ${done}`,
    ),
    row.swapCopyId
      ? receivedCopyStatement(
          db,
          row.id,
          "seller_id",
          "seller_add_to_shelf",
          "swap_copy_id",
          done,
          now,
        )
      : null,
    fulfilWantedStatement(db, row.buyerId, copyWorkId, done, now),
    fulfilWantedStatement(db, row.sellerId, swapWorkId, done, now),
    bumpTradesCompleted(db, row.sellerId, done, now),
    bumpTradesCompleted(db, row.buyerId, done, now),
    db.run(
      sql`UPDATE users SET crest_dirty = 1 WHERE id IN (${row.sellerId ?? ""}, ${row.buyerId ?? ""}) AND ${done}`,
    ),
    ...notices.map((n) => n.statement),
    ...(row.conversationId
      ? [
          ...guardedSystemMessageStatements(
            db,
            row.conversationId,
            "trade_completed",
            "Trade complete. You can now leave a review.",
            now,
            done,
          ),
          db.run(
            sql`UPDATE conversations SET closed_at = ${now + CONVERSATION_GRACE_MS} WHERE id = ${row.conversationId} AND ${done}`,
          ),
        ]
      : []),
  ];
  await runBatch(
    db,
    statements.filter((s): s is Statement => s !== null),
  );
  const completed = await db
    .select({ id: trades.id })
    .from(trades)
    .where(and(eq(trades.id, row.id), eq(trades.status, "completed"), eq(trades.completedAt, now)))
    .get();
  if (completed) await queueJobs(jobs, await pushesForInserted(db, notices));
  return completed !== undefined;
}

/** `POST /trades/:id/confirm` (FR-TRD-02): completes once both parties confirm. */
export async function confirmTrade(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  tradeId: string,
  addToShelf: boolean,
  now: number,
): Promise<Trade> {
  const row = await participantTrade(db, user.id, tradeId);
  if (row.status !== "arranging") throw new AppError("TRADE_NOT_ARRANGING");
  const asSeller = row.sellerId === user.id;
  const [updated] = await db
    .update(trades)
    .set(
      asSeller
        ? { sellerConfirmedAt: now, sellerAddToShelf: addToShelf, updatedAt: now }
        : { buyerConfirmedAt: now, buyerAddToShelf: addToShelf, updatedAt: now },
    )
    .where(
      and(
        eq(trades.id, row.id),
        eq(trades.status, "arranging"),
        asSeller ? isNull(trades.sellerConfirmedAt) : isNull(trades.buyerConfirmedAt),
      ),
    )
    .returning();
  const current = updated ?? (await participantTrade(db, user.id, tradeId));
  if (current.status !== "arranging") throw new AppError("TRADE_NOT_ARRANGING");
  if (current.sellerConfirmedAt !== null && current.buyerConfirmedAt !== null) {
    await completeTrade(
      db,
      jobs,
      current,
      sql`seller_confirmed_at IS NOT NULL AND buyer_confirmed_at IS NOT NULL`,
      now,
    );
  }
  return getTrade(db, config, user.id, tradeId, now);
}

/**
 * Release a trade's copies and close it (cancel, E-6.7; or 30-day timeout,
 * E-6.9), guarded on the trade still arranging.
 */
async function releaseTrade(
  db: Db,
  jobs: Queue<JobMessage>,
  row: TradeRow,
  update: SQL,
  done: SQL,
  notice: Parameters<typeof guardedNotificationStatement>[1] | null,
  systemText: string,
  event: string,
  now: number,
): Promise<boolean> {
  const notified = notice ? guardedNotificationStatement(db, notice, done, now) : null;
  const copyIds = [row.copyId, ...(row.swapCopyId ? [row.swapCopyId] : [])];
  await runBatch(db, [
    db.run(update),
    db.run(
      sql`UPDATE copies SET availability = 'available', updated_at = ${now} WHERE ${inList(sql.raw("id"), copyIds)} AND availability = 'reserved' AND ${done}`,
    ),
    ...(notified ? [notified.statement] : []),
    ...(row.conversationId
      ? [
          ...guardedSystemMessageStatements(db, row.conversationId, event, systemText, now, done),
          db.run(
            sql`UPDATE conversations SET closed_at = ${now + CONVERSATION_GRACE_MS} WHERE id = ${row.conversationId} AND ${done}`,
          ),
        ]
      : []),
  ]);
  const applied = await db
    .select({ id: trades.id })
    .from(trades)
    .where(and(eq(trades.id, row.id), done))
    .get();
  if (applied && notified) await queueJobs(jobs, await pushesForInserted(db, [notified]));
  return applied !== undefined;
}

/** `POST /trades/:id/cancel` (FR-TRD-04, E-6.7). */
export async function cancelTrade(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  tradeId: string,
  reason: TradeCancelReason,
  now: number,
): Promise<Trade> {
  const row = await participantTrade(db, user.id, tradeId);
  if (row.status !== "arranging") throw new AppError("TRADE_NOT_ARRANGING");
  const other = row.sellerId === user.id ? row.buyerId : row.sellerId;
  const { copyWorkId } = await workIdsOf(db, row);
  const applied = await releaseTrade(
    db,
    jobs,
    row,
    sql`UPDATE trades SET status = 'cancelled', cancelled_by = ${user.id}, cancel_reason = ${reason}, closed_at = ${now}, updated_at = ${now} WHERE id = ${row.id} AND status = 'arranging'`,
    sql`EXISTS (SELECT 1 FROM trades WHERE id = ${row.id} AND status = 'cancelled' AND closed_at = ${now} AND cancelled_by = ${user.id})`,
    other
      ? {
          userId: other,
          type: "trade_cancelled",
          data: { tradeId: row.id, workId: copyWorkId, actorId: user.id },
          push: true,
        }
      : null,
    `@${user.handle ?? "former_member"} cancelled the trade.`,
    "trade_cancelled",
    now,
  );
  if (!applied) throw new AppError("TRADE_NOT_ARRANGING");
  return getTrade(db, config, user.id, tradeId, now);
}

// ------------------------------------------------------------------- reviews

/** Rating average (one decimal) and count for a member, from visible reviews. */
export function ratingStatement(db: Db, userId: string, now: number) {
  return db.run(sql`INSERT INTO user_stats (user_id, rating_avg, rating_count, computed_at)
    SELECT ${userId}, ROUND(AVG(rating), 1), COUNT(*), ${now} FROM reviews WHERE reviewee_id = ${userId} AND removed_at IS NULL
    ON CONFLICT (user_id) DO UPDATE SET rating_avg = excluded.rating_avg, rating_count = excluded.rating_count`);
}

/** `POST /trades/:id/review` (FR-TRD-06). */
export async function createReview(
  db: Db,
  jobs: Queue<JobMessage>,
  user: UserRow,
  tradeId: string,
  input: CreateReviewInput,
  now: number,
): Promise<Review> {
  const row = await participantTrade(db, user.id, tradeId);
  const revieweeId = row.sellerId === user.id ? row.buyerId : row.sellerId;
  if (
    row.status !== "completed" ||
    row.completedAt === null ||
    now >= row.completedAt + REVIEW_WINDOW_MS ||
    revieweeId === null
  ) {
    throw new AppError("REVIEW_NOT_ALLOWED");
  }
  const id = newId("rev", now);
  const notice = notificationStatements(
    db,
    [
      {
        userId: revieweeId,
        type: "review_received",
        data: { tradeId: row.id, actorId: user.id, rating: input.rating },
        push: true,
      },
    ],
    now,
  );
  try {
    await runBatch(db, [
      db.insert(reviews).values({
        id,
        tradeId: row.id,
        reviewerId: user.id,
        revieweeId,
        rating: input.rating,
        comment: input.comment ? input.comment : null,
        createdAt: now,
        updatedAt: now,
      }),
      ratingStatement(db, revieweeId, now),
      ...notice.statements,
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("REVIEW_EXISTS");
    throw error;
  }
  await queueJobs(jobs, notice.pushes);
  return reviewDto(db, id, user.id, now);
}

async function reviewDto(db: Db, reviewId: string, viewerId: string, now: number): Promise<Review> {
  const row = await db.select().from(reviews).where(eq(reviews.id, reviewId)).get();
  if (!row) throw new AppError("NOT_FOUND");
  const people = await loadUsersPublic(db, [row.reviewerId]);
  return toReviewDto(row, people(row.reviewerId), viewerId, now);
}

async function authoredReview(db: Db, userId: string, reviewId: string): Promise<ReviewRow> {
  const row = await db
    .select()
    .from(reviews)
    .where(and(eq(reviews.id, reviewId), isNull(reviews.removedAt)))
    .get();
  if (!row) throw new AppError("NOT_FOUND");
  if (row.reviewerId !== userId) throw new AppError("FORBIDDEN");
  return row;
}

/** `PATCH /reviews/:id`: the author, within 48 hours (FR-TRD-06). */
export async function patchReview(
  db: Db,
  user: UserRow,
  reviewId: string,
  input: PatchReviewInput,
  now: number,
): Promise<Review> {
  const row = await authoredReview(db, user.id, reviewId);
  if (now >= row.createdAt + REVIEW_EDIT_MS) throw new AppError("REVIEW_EDIT_WINDOW_CLOSED");
  await runBatch(db, [
    db
      .update(reviews)
      .set({
        ...(input.rating !== undefined ? { rating: input.rating } : {}),
        ...(input.comment !== undefined ? { comment: input.comment } : {}),
        updatedAt: now,
      })
      .where(eq(reviews.id, row.id)),
    ratingStatement(db, row.revieweeId, now),
  ]);
  return reviewDto(db, row.id, user.id, now);
}

/** `DELETE /reviews/:id`: the author within 48 hours, or an admin at any time (soft removal). */
export async function deleteReview(
  db: Db,
  user: UserRow,
  reviewId: string,
  now: number,
): Promise<void> {
  const isAdmin = user.role === "admin" && user.status === "active";
  const row = isAdmin
    ? await db
        .select()
        .from(reviews)
        .where(and(eq(reviews.id, reviewId), isNull(reviews.removedAt)))
        .get()
    : await authoredReview(db, user.id, reviewId);
  if (!row) throw new AppError("NOT_FOUND");
  const asAuthor = row.reviewerId === user.id;
  if (!isAdmin && asAuthor && now >= row.createdAt + REVIEW_EDIT_MS)
    throw new AppError("REVIEW_EDIT_WINDOW_CLOSED");
  await runBatch(db, [
    asAuthor && !isAdmin
      ? db.delete(reviews).where(eq(reviews.id, row.id))
      : db.update(reviews).set({ removedAt: now, updatedAt: now }).where(eq(reviews.id, row.id)),
    ratingStatement(db, row.revieweeId, now),
  ]);
}

const reviewCursor = z.object({ t: z.number().int(), id: z.string() });

/** Visible reviews a member received, newest first (public profile). */
export async function listReviewsReceived(
  db: Db,
  revieweeId: string,
  query: { limit: number; cursor?: string | undefined },
  viewerId: string | null,
  now: number,
): Promise<Page<Review>> {
  const filters: (SQL | undefined)[] = [
    eq(reviews.revieweeId, revieweeId),
    isNull(reviews.removedAt),
  ];
  if (query.cursor) {
    const c = decodeCursor(reviewCursor, query.cursor);
    filters.push(sql`(${reviews.createdAt}, ${reviews.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await db
    .select()
    .from(reviews)
    .where(and(...filters))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(query.limit + 1);
  const page = toPage(
    rows,
    query.limit,
    (row) => row,
    (row) => ({ t: row.createdAt, id: row.id }),
  );
  const people = await loadUsersPublic(
    db,
    page.items.map((row) => row.reviewerId),
  );
  return {
    items: page.items.map((row) => toReviewDto(row, people(row.reviewerId), viewerId, now)),
    nextCursor: page.nextCursor,
  };
}

// ------------------------------------------------------------------- daily

/**
 * Morning housekeeping (§4.8, E-6.8, E-6.9): reminders 3 and 7 days after one
 * confirmation, auto-complete after 14 days, `unconfirmed` after 30 days with
 * no confirmation.
 */
export async function tradeHousekeeping(
  db: Db,
  jobs: Queue<JobMessage>,
  now: number,
): Promise<{ reminded: number; completed: number; unconfirmed: number }> {
  const open = await db
    .select()
    .from(trades)
    .where(
      and(
        eq(trades.status, "arranging"),
        sql`${trades.acceptedAt} <= ${now - REMINDER_DAYS[0] * DAY_MS}`,
      ),
    )
    .orderBy(trades.acceptedAt)
    .limit(500);
  let reminded = 0;
  let completed = 0;
  let unconfirmed = 0;
  for (const row of open) {
    if (reminded + completed + unconfirmed >= HOUSEKEEPING_MAX_ACTIONS) break;
    const first = firstConfirmation(row);
    if (first === null) {
      if (now - row.acceptedAt < UNCONFIRMED_MS) continue;
      const { copyWorkId } = await workIdsOf(db, row);
      const done = await releaseTrade(
        db,
        jobs,
        row,
        sql`UPDATE trades SET status = 'unconfirmed', closed_at = ${now}, updated_at = ${now} WHERE id = ${row.id} AND status = 'arranging' AND seller_confirmed_at IS NULL AND buyer_confirmed_at IS NULL`,
        sql`EXISTS (SELECT 1 FROM trades WHERE id = ${row.id} AND status = 'unconfirmed' AND closed_at = ${now})`,
        row.sellerId
          ? {
              userId: row.sellerId,
              type: "trade_unconfirmed",
              data: { tradeId: row.id, copyId: row.copyId, workId: copyWorkId },
              push: true,
            }
          : null,
        "The trade wasn't confirmed within 30 days, so it was closed.",
        "trade_unconfirmed",
        now,
      );
      if (done) unconfirmed += 1;
      continue;
    }
    if (now - first >= AUTOCOMPLETE_MS) {
      if (await completeTrade(db, jobs, row, sql`1 = 1`, now)) completed += 1;
      continue;
    }
    const due = REMINDER_DAYS.findIndex(
      (days, index) => row.reminderCount === index && now - first >= days * DAY_MS,
    );
    if (due === -1) continue;
    const pending = row.sellerConfirmedAt === null ? row.sellerId : row.buyerId;
    const other = pending === row.sellerId ? row.buyerId : row.sellerId;
    if (!pending) continue;
    const { copyWorkId } = await workIdsOf(db, row);
    const notice = notificationStatements(
      db,
      [
        {
          userId: pending,
          type: "trade_confirm_reminder",
          data: { tradeId: row.id, workId: copyWorkId, actorId: other ?? undefined },
          push: true,
        },
      ],
      now,
    );
    await runBatch(db, [
      db
        .update(trades)
        .set({ reminderCount: due + 1, updatedAt: now })
        .where(and(eq(trades.id, row.id), eq(trades.reminderCount, due))),
      ...notice.statements,
    ]);
    await queueJobs(jobs, notice.pushes);
    reminded += 1;
  }
  return { reminded, completed, unconfirmed };
}

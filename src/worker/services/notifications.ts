/**
 * Notifications (SPEC.md FR-NOTIF, §13.5 catalogue, §4.7.14).
 * Rows store IDs and amounts only; titles and bodies are rendered on read from
 * current work titles and handles, so they never carry another member's free
 * text (the one exception, `account_warning`, is moderator-written).
 */
import { and, count, desc, eq, inArray, isNull, lt, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { formatDisplayDate, toIso } from "../../shared/dates.ts";
import { formatDistance } from "../../shared/geo/fsa.ts";
import { newId } from "../../shared/ids.ts";
import { formatCents } from "../../shared/money.ts";
import type { Notification } from "../../shared/schemas/notifications.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import { type NotifyPrefs, notifications, users, works } from "../db/schema.ts";
import { inList } from "../db/sql.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";

export const NOTIFICATION_TYPES = [
  "offer_received",
  "offer_countered",
  "offer_accepted",
  "offer_declined",
  "offer_superseded",
  "offer_expired",
  "message_received",
  "wanted_match",
  "trade_confirm_reminder",
  "trade_completed",
  "trade_cancelled",
  "trade_unconfirmed",
  "review_received",
  "loan_created",
  "loan_due",
  "loan_due_borrower",
  "loan_returned",
  "crest_tier_up",
  "account_warning",
  "report_resolved",
  "ops_job_failed",
  "ops_budget_warning",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type PushCategory = keyof NotifyPrefs["push"];

/** §13.5 "Push" column: the preference toggle per type; null = in-app only. */
export const PUSH_CATEGORY: Record<NotificationType, PushCategory | null> = {
  offer_received: "offers",
  offer_countered: "offers",
  offer_accepted: "offers",
  offer_declined: "offers",
  offer_superseded: "offers",
  offer_expired: null,
  message_received: "messages",
  wanted_match: "wanted",
  trade_confirm_reminder: "trades",
  trade_completed: "trades",
  trade_cancelled: "trades",
  trade_unconfirmed: "trades",
  review_received: "trades",
  loan_created: "loans",
  loan_due: "loans",
  loan_due_borrower: "loans",
  loan_returned: null,
  crest_tier_up: null,
  account_warning: null,
  report_resolved: null,
  ops_job_failed: null,
  ops_budget_warning: null,
};

/** What a notification row may hold: IDs, amounts and dates (§4.4.5). */
export interface NotificationData {
  workId?: string | undefined;
  /** The member whose handle appears in the text. */
  actorId?: string | undefined;
  offerId?: string;
  tradeId?: string;
  conversationId?: string;
  copyId?: string;
  amountCents?: number | null;
  swap?: boolean;
  distanceKm?: number | null;
  rating?: number;
  date?: number | null;
  borrowerName?: string;
  tier?: string;
  text?: string;
  jobType?: string;
  percent?: number;
  budget?: string;
}

export interface NewNotification {
  userId: string;
  type: NotificationType;
  data: NotificationData;
  /** Queue a push (subject to the member's preferences, checked by `push.send`). */
  push: boolean;
}

/**
 * Insert statements for `items` (run them in the caller's batch) and the
 * `push.send` messages to queue once the batch commits.
 */
export function notificationStatements(db: Db, items: readonly NewNotification[], now: number) {
  const rows = items.map((item) => ({
    id: newId("ntf", now),
    userId: item.userId,
    type: item.type,
    data: item.data as Record<string, unknown>,
    createdAt: now,
  }));
  const statements = rows.map((row) => db.insert(notifications).values(row));
  const pushes: JobMessage[] = rows.flatMap((row, index) =>
    items[index]?.push && PUSH_CATEGORY[items[index].type] !== null
      ? [{ type: "push.send", v: 1, userId: row.userId, notificationId: row.id } as const]
      : [],
  );
  return { statements, pushes };
}

/**
 * One notification that is inserted only if `guard` holds when the batch runs.
 * Used inside atomic batches whose earlier statements may have done nothing
 * (for example a lost race to accept an offer).
 */
export function guardedNotificationStatement(
  db: Db,
  item: NewNotification,
  guard: SQL,
  now: number,
) {
  const id = newId("ntf", now);
  const statement = db.run(
    sql`INSERT INTO notifications (id, user_id, type, data, created_at) SELECT ${id}, ${item.userId}, ${item.type}, ${JSON.stringify(item.data)}, ${now} WHERE ${guard}`,
  );
  const push: JobMessage | null =
    item.push && PUSH_CATEGORY[item.type] !== null
      ? { type: "push.send", v: 1, userId: item.userId, notificationId: id }
      : null;
  return { statement, id, push };
}

/** Pushes for the guarded notifications that were actually inserted. */
export async function pushesForInserted(
  db: Db,
  candidates: readonly { id: string; push: JobMessage | null }[],
): Promise<JobMessage[]> {
  const wanted = candidates.filter((c) => c.push !== null);
  if (wanted.length === 0) return [];
  const rows = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      inList(
        notifications.id,
        wanted.map((c) => c.id),
      ),
    );
  const inserted = new Set(rows.map((row) => row.id));
  return wanted.flatMap((c) => (c.push && inserted.has(c.id) ? [c.push] : []));
}

/** Queue jobs in chunks of 100 (the `sendBatch` limit). Failures are logged by callers. */
export async function queueJobs(
  jobs: Queue<JobMessage>,
  messages: readonly JobMessage[],
): Promise<void> {
  for (let i = 0; i < messages.length; i += 100) {
    await jobs.sendBatch(messages.slice(i, i + 100).map((body) => ({ body })));
  }
}

/** Insert notifications now and queue their pushes. */
export async function notify(
  db: Db,
  jobs: Queue<JobMessage>,
  items: readonly NewNotification[],
  now: number,
): Promise<void> {
  if (items.length === 0) return;
  const { statements, pushes } = notificationStatements(db, items, now);
  await runBatch(db, statements);
  await queueJobs(jobs, pushes);
}

// ------------------------------------------------------------------- render

interface RenderContext {
  title: (workId: string | undefined) => string;
  handle: (userId: string | undefined) => string;
  now: number;
}

function money(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? "" : formatCents(cents, "Free");
}

function render(
  type: string,
  d: NotificationData,
  ctx: RenderContext,
): { title: string; body: string; href: string } {
  const title = ctx.title(d.workId);
  const who = `@${ctx.handle(d.actorId)}`;
  const date = d.date ? formatDisplayDate(d.date, ctx.now) : "";
  switch (type as NotificationType) {
    case "offer_received":
      return {
        title: `New offer on ${title}`,
        body: `${who} offered ${d.swap ? "a swap" : money(d.amountCents)}.`,
        href: `/offers/${d.offerId}`,
      };
    case "offer_countered":
      return {
        title: `Counter-offer on ${title}`,
        body: `${who} countered with ${money(d.amountCents)}.`,
        href: `/offers/${d.offerId}`,
      };
    case "offer_accepted":
      return {
        title: "Offer accepted!",
        body: `${who} accepted your offer for ${title}. Arrange a meetup.`,
        href: `/trades/${d.tradeId}`,
      };
    case "offer_declined":
      return {
        title: "Offer declined",
        body: `${who} declined your offer for ${title}.`,
        href: `/offers/${d.offerId}`,
      };
    case "offer_superseded":
      return {
        title: `${title} is no longer available`,
        body: "The seller accepted another offer.",
        href: `/offers/${d.offerId}`,
      };
    case "offer_expired":
      return {
        title: "Offer expired",
        body: `The offer for ${title} expired after 72 hours.`,
        href: `/offers/${d.offerId}`,
      };
    case "message_received":
      return {
        title: `Message from ${who}`,
        body: `About ${title}`,
        href: `/messages/${d.conversationId}`,
      };
    case "wanted_match": {
      const price =
        d.amountCents === null || d.amountCents === undefined
          ? "Open to offers"
          : money(d.amountCents);
      const distance =
        d.distanceKm === null || d.distanceKm === undefined
          ? ""
          : ` · ${formatDistance(d.distanceKm)} away`;
      return {
        title: `${title} is available nearby`,
        body: `${price}${distance}`,
        href: `/l/${d.copyId}`,
      };
    }
    case "trade_confirm_reminder":
      return {
        title: "Did your trade happen?",
        body: `Confirm your trade for ${title} with ${who}.`,
        href: `/trades/${d.tradeId}`,
      };
    case "trade_completed":
      return {
        title: "Trade complete",
        body: `Leave a review for ${who}.`,
        href: `/trades/${d.tradeId}`,
      };
    case "trade_cancelled":
      return {
        title: "Trade cancelled",
        body: `${who} cancelled the trade for ${title}.`,
        href: `/trades/${d.tradeId}`,
      };
    case "trade_unconfirmed":
      return {
        title: `Is ${title} still on your shelf?`,
        body: "The trade wasn't confirmed, so the book is available again.",
        href: `/library/${d.copyId}`,
      };
    case "review_received":
      return {
        title: "New review",
        body: `${who} rated your trade ${d.rating}/5.`,
        href: `/u/${ctx.handle(d.actorId)}`,
      };
    case "loan_created":
      return {
        title: `${who} lent you ${title}`,
        body: `Due ${date || "whenever you're done"}.`,
        href: "/loans",
      };
    case "loan_due":
      return {
        title: `${title} is due back`,
        body: `Lent to ${d.actorId ? who : (d.borrowerName ?? "a friend")} on ${date}.`,
        href: "/loans",
      };
    case "loan_due_borrower":
      return {
        title: `Time to return ${title}?`,
        body: `${who} lent it to you on ${date}.`,
        href: "/loans",
      };
    case "loan_returned":
      return {
        title: "Loan closed",
        body: `${who} marked ${title} as returned.`,
        href: "/loans",
      };
    case "crest_tier_up": {
      const tier = d.tier ? d.tier.charAt(0).toUpperCase() + d.tier.slice(1) : "";
      return {
        title: `You've risen to ${tier}!`,
        body: "Your shelf is rarer than ever.",
        href: "/crest",
      };
    }
    case "account_warning":
      return {
        title: "A note from Shelfdom moderators",
        body: d.text ?? "",
        href: "/notifications",
      };
    case "report_resolved":
      return {
        title: "Thanks for your report",
        body: "We've reviewed it and taken appropriate action.",
        href: "/notifications",
      };
    case "ops_job_failed":
      return {
        title: "Background job failed",
        body: `${d.jobType ?? "A job"} failed after retries.`,
        href: "/admin",
      };
    case "ops_budget_warning":
      return {
        title: `Daily budget at ${d.percent ?? 0}%`,
        body: `${d.budget ?? "A"} usage is high today.`,
        href: "/admin",
      };
    default:
      return { title: "Notification", body: "", href: "/notifications" };
  }
}

type NotificationRow = typeof notifications.$inferSelect;

/** Render rows, loading every referenced title and handle in one batch. */
export async function toNotificationDtos(
  db: Db,
  rows: readonly NotificationRow[],
  now: number,
): Promise<Notification[]> {
  const data = rows.map((row) => row.data as NotificationData);
  const workIds = [...new Set(data.flatMap((d) => (d.workId ? [d.workId] : [])))];
  const userIds = [...new Set(data.flatMap((d) => (d.actorId ? [d.actorId] : [])))];
  const [workRows, userRows] = await Promise.all([
    workIds.length
      ? db
          .select({ id: works.id, title: works.title })
          .from(works)
          .where(inArray(works.id, workIds))
      : Promise.resolve([]),
    userIds.length
      ? db
          .select({ id: users.id, handle: users.handle, status: users.status })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
  ]);
  const titles = new Map(workRows.map((row) => [row.id, row.title]));
  const handles = new Map(
    userRows.map((row) => [row.id, row.status === "deleted" ? null : row.handle]),
  );
  const ctx: RenderContext = {
    title: (id) => (id ? (titles.get(id) ?? "a book") : "a book"),
    handle: (id) => (id ? (handles.get(id) ?? "former_member") : "former_member"),
    now,
  };
  return rows.map((row, index) => ({
    id: row.id,
    type: row.type,
    ...render(row.type, data[index] ?? {}, ctx),
    readAt: row.readAt === null ? null : toIso(row.readAt),
    createdAt: toIso(row.createdAt),
  }));
}

// ------------------------------------------------------------------- read

const cursorSchema = z.object({ id: z.string() });

/** `GET /notifications`, newest first (idx_notifications_user). */
export async function listNotifications(
  db: Db,
  userId: string,
  query: { unreadOnly: boolean; limit: number; cursor?: string | undefined },
  now: number,
): Promise<Page<Notification>> {
  const filters = [eq(notifications.userId, userId)];
  if (query.unreadOnly) filters.push(isNull(notifications.readAt));
  if (query.cursor) filters.push(lt(notifications.id, decodeCursor(cursorSchema, query.cursor).id));
  const rows = await db
    .select()
    .from(notifications)
    .where(and(...filters))
    .orderBy(desc(notifications.id))
    .limit(query.limit + 1);
  const page = toPage(
    rows,
    query.limit,
    (row) => row,
    (row) => ({ id: row.id }),
  );
  return { items: await toNotificationDtos(db, page.items, now), nextCursor: page.nextCursor };
}

/** Unread notifications (idx_notifications_user_unread). Hot query. */
export async function unreadNotificationCount(db: Db, userId: string): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .get();
  return row?.n ?? 0;
}

export async function markNotificationsRead(
  db: Db,
  userId: string,
  target: { ids: string[] } | { all: true },
  now: number,
): Promise<void> {
  const scope =
    "all" in target
      ? and(eq(notifications.userId, userId), isNull(notifications.readAt))
      : and(
          eq(notifications.userId, userId),
          inArray(notifications.id, target.ids),
          isNull(notifications.readAt),
        );
  await db.update(notifications).set({ readAt: now }).where(scope);
}

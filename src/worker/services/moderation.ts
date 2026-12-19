/**
 * Admin and moderation (SPEC.md §2.3.19 FR-ADMIN-01 to 03, §4.7.16, §6.6):
 * metrics, the report queue and its actions, suspension, and the audit log.
 */
import { and, asc, count, desc, eq, gt, gte, lt, ne, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { DAY_MS, dayBucket, toIso } from "../../shared/dates.ts";
import { newId } from "../../shared/ids.ts";
import type {
  AdminMetrics,
  AdminReportsQuery,
  AdminUser,
  ReportAdmin,
  ReportDetail,
  ReportTarget,
  ResolveReportInput,
} from "../../shared/schemas/admin.ts";
import { runBatch, type Statement } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import {
  auditLog,
  copies,
  messages,
  offers,
  reports,
  reviews,
  tales,
  trades,
  type UserRow,
  userStats,
  users,
  works,
} from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";
import { getCounter, incrementCounterStatement } from "./counters.ts";
import { closeOffersStatements } from "./marketplace/offers.ts";
import { ratingStatement } from "./marketplace/trades.ts";
import {
  guardedNotificationStatement,
  type NewNotification,
  notificationStatements,
  pushesForInserted,
  queueJobs,
} from "./notifications.ts";
import { loadUsersPublic, toUserPublic } from "./profile.ts";

type ReportRow = typeof reports.$inferSelect;
const iso = (ms: number | null) => (ms === null ? null : toIso(ms));
const CONTEXT_EACH_SIDE = 5;
const REMOVED_MESSAGE = "[removed by a moderator]";

/** An `audit_log` row (FR-ADMIN-03). Metadata holds IDs and codes only, never personal data. */
function auditStatement(
  db: Db,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, string>,
  now: number,
) {
  return db.insert(auditLog).values({
    id: newId("aud", now),
    actorId,
    action,
    targetType,
    targetId,
    metadata,
    createdAt: now,
  });
}

// ------------------------------------------------------------------- metrics

/** `GET /admin/metrics` (FR-ADMIN-01). */
export async function adminMetrics(db: Db, config: AppConfig, now: number): Promise<AdminMetrics> {
  const dayStart = dayBucket(now) * DAY_MS;
  const weekAgo = now - 7 * DAY_MS;
  const n = (
    where: SQL | undefined,
    table: typeof users | typeof copies | typeof offers | typeof trades | typeof reports,
  ) => db.select({ n: count() }).from(table).where(where);
  const [total, today, week, listings, offersToday, completed, open] = await db.batch([
    n(eq(users.status, "active"), users),
    n(and(eq(users.status, "active"), gte(users.lastActiveAt, dayStart)), users),
    n(and(eq(users.status, "active"), gte(users.lastActiveAt, weekAgo)), users),
    db
      .select({ n: count() })
      .from(copies)
      .innerJoin(users, eq(users.id, copies.ownerId))
      .where(
        and(
          eq(copies.availability, "available"),
          ne(copies.visibility, "private"),
          eq(users.status, "active"),
        ),
      ),
    n(gte(offers.createdAt, dayStart), offers),
    n(and(eq(trades.status, "completed"), gte(trades.completedAt, weekAgo)), trades),
    n(eq(reports.status, "open"), reports),
  ]);
  const first = (rows: { n: number }[]) => rows[0]?.n ?? 0;
  const [aiToday, emailsToday] = await Promise.all([
    getCounter(db, "ai_requests", now),
    getCounter(db, "emails_sent", now),
  ]);
  return {
    members: { total: first(total), activeToday: first(today), active7d: first(week) },
    listingsActive: first(listings),
    offersToday: first(offersToday),
    tradesCompleted7d: first(completed),
    reportsOpen: first(open),
    ai: { requestsToday: aiToday, budget: config.GEMINI_DAILY_REQUEST_BUDGET },
    email: { sentToday: emailsToday, budget: config.EMAIL_DAILY_BUDGET },
    generatedAt: toIso(now),
  };
}

// ------------------------------------------------------------------- reports

async function toReportAdmins(db: Db, rows: readonly ReportRow[]): Promise<ReportAdmin[]> {
  const people = await loadUsersPublic(
    db,
    rows.flatMap((row) => [row.reporterId, row.targetUserId]),
  );
  return rows.map((row) => ({
    id: row.id,
    targetType: row.targetType,
    targetId: row.targetId,
    targetUser: row.targetType === "tale" ? null : people(row.targetUserId),
    reporter: people(row.reporterId),
    reason: row.reason,
    details: row.details,
    status: row.status,
    resolution: row.resolution,
    resolutionNote: row.resolutionNote,
    createdAt: toIso(row.createdAt),
    resolvedAt: iso(row.resolvedAt),
  }));
}

const cursorSchema = z.object({ id: z.string() });

/** `GET /admin/reports`: oldest first (FR-ADMIN-02). */
export async function listReports(db: Db, query: AdminReportsQuery): Promise<Page<ReportAdmin>> {
  const filters = [eq(reports.status, query.status)];
  if (query.cursor) filters.push(gt(reports.id, decodeCursor(cursorSchema, query.cursor).id));
  const rows = await db
    .select()
    .from(reports)
    .where(and(...filters))
    .orderBy(asc(reports.id))
    .limit(query.limit + 1);
  const page = toPage(
    rows,
    query.limit,
    (row) => row,
    (row) => ({ id: row.id }),
  );
  return { items: await toReportAdmins(db, page.items), nextCursor: page.nextCursor };
}

async function reportRow(db: Db, reportId: string): Promise<ReportRow> {
  const row = await db.select().from(reports).where(eq(reports.id, reportId)).get();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

async function loadTarget(db: Db, row: ReportRow): Promise<ReportTarget> {
  const gone = { kind: "gone" } as const;
  switch (row.targetType) {
    case "user": {
      const user = await db.select().from(users).where(eq(users.id, row.targetId)).get();
      return user
        ? { kind: "user", displayName: user.displayName, bio: user.bio, status: user.status }
        : gone;
    }
    case "copy": {
      const copy = await db
        .select({ copy: copies, title: works.title })
        .from(copies)
        .innerJoin(works, eq(works.id, copies.workId))
        .where(eq(copies.id, row.targetId))
        .get();
      return copy
        ? {
            kind: "copy",
            title: copy.title,
            sellerNotes: copy.copy.sellerNotes,
            locationHint: copy.copy.locationHint,
            listed: copy.copy.visibility !== "private" && copy.copy.availability === "available",
          }
        : gone;
    }
    case "message": {
      const message = await db.select().from(messages).where(eq(messages.id, row.targetId)).get();
      return message
        ? { kind: "message", conversationId: message.conversationId, body: message.body }
        : gone;
    }
    case "review": {
      const review = await db.select().from(reviews).where(eq(reviews.id, row.targetId)).get();
      return review
        ? {
            kind: "review",
            rating: review.rating,
            comment: review.comment,
            removed: review.removedAt !== null,
          }
        : gone;
    }
    case "tale": {
      const tale = await db
        .select({ tale: tales, title: works.title })
        .from(tales)
        .innerJoin(works, eq(works.id, tales.workId))
        .where(eq(tales.workId, row.targetId))
        .get();
      return tale
        ? {
            kind: "tale",
            workId: row.targetId,
            title: tale.title,
            hook: tale.tale.hook,
            backstory: tale.tale.backstory,
            reportCount: tale.tale.reportCount,
          }
        : gone;
    }
  }
}

/** Up to 5 messages on each side of the reported one (FR-ADMIN-02). */
async function messageContext(db: Db, conversationId: string, messageId: string) {
  const inConversation = eq(messages.conversationId, conversationId);
  const [before, after] = await Promise.all([
    db
      .select()
      .from(messages)
      .where(and(inConversation, lt(messages.id, messageId)))
      .orderBy(desc(messages.id))
      .limit(CONTEXT_EACH_SIDE),
    db
      .select()
      .from(messages)
      .where(and(inConversation, gte(messages.id, messageId)))
      .orderBy(asc(messages.id))
      .limit(CONTEXT_EACH_SIDE + 1),
  ]);
  const rows = [...before.reverse(), ...after];
  const people = await loadUsersPublic(
    db,
    rows.map((m) => m.senderId),
  );
  return rows.map((m) => ({
    id: m.id,
    senderHandle: m.senderId ? people(m.senderId).handle : null,
    kind: m.kind,
    body: m.body,
    createdAt: toIso(m.createdAt),
    reported: m.id === messageId,
  }));
}

/**
 * `GET /admin/reports/:id`. Audit-logged; for a message report the read of the
 * conversation is logged as `conversation.view` (FR-ADMIN-03).
 */
export async function getReportDetail(
  db: Db,
  admin: UserRow,
  reportId: string,
  now: number,
): Promise<ReportDetail> {
  const row = await reportRow(db, reportId);
  const target = await loadTarget(db, row);
  const context =
    target.kind === "message"
      ? await messageContext(db, target.conversationId, row.targetId)
      : null;
  await (target.kind === "message"
    ? auditStatement(
        db,
        admin.id,
        "conversation.view",
        "conversation",
        target.conversationId,
        { reportId },
        now,
      )
    : auditStatement(db, admin.id, "report.view", "report", reportId, {}, now));
  const [dto] = await toReportAdmins(db, [row]);
  if (!dto) throw new AppError("NOT_FOUND");
  return { ...dto, target, context };
}

/** Statements that remove the reported content (resolution `content_removed`). */
async function removeContentStatements(
  db: Db,
  admin: UserRow,
  row: ReportRow,
  guard: SQL,
  now: number,
) {
  const pushes: JobMessage[] = [];
  switch (row.targetType) {
    case "user":
      return {
        statements: [
          db
            .update(users)
            .set({ bio: null, updatedAt: now })
            .where(and(eq(users.id, row.targetId), guard)),
        ],
        pushes,
      };
    case "copy": {
      // The listing comes down; the member keeps the book in their library.
      const closed = await closeOffersStatements(db, [row.targetId], admin.id, now);
      return {
        statements: [
          db
            .update(copies)
            .set({
              visibility: "private",
              listedAt: null,
              sellerNotes: null,
              locationHint: null,
              updatedAt: now,
            })
            .where(and(eq(copies.id, row.targetId), guard)),
          ...closed.statements,
        ],
        pushes: closed.pushes,
      };
    }
    case "message":
      return {
        statements: [
          db.run(sql`UPDATE conversations SET last_message_preview = ${REMOVED_MESSAGE}
            WHERE id = (SELECT conversation_id FROM messages WHERE id = ${row.targetId})
              AND (SELECT id FROM messages m WHERE m.conversation_id = conversations.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) = ${row.targetId}
              AND ${guard}`),
          db
            .update(messages)
            .set({ body: REMOVED_MESSAGE })
            .where(and(eq(messages.id, row.targetId), guard)),
        ],
        pushes,
      };
    case "review": {
      const review = await db
        .select({ revieweeId: reviews.revieweeId })
        .from(reviews)
        .where(eq(reviews.id, row.targetId))
        .get();
      return {
        statements: [
          db
            .update(reviews)
            .set({ removedAt: now, updatedAt: now })
            .where(and(eq(reviews.id, row.targetId), guard)),
          ...(review ? [ratingStatement(db, review.revieweeId, now)] : []),
        ],
        pushes,
      };
    }
    case "tale":
      // FR-TALE-03: cleared, so the next member request writes it again; report_count stays.
      return {
        statements: [
          db
            .update(tales)
            .set({
              status: "unavailable",
              hook: null,
              facts: null,
              backstory: null,
              sources: null,
              retryAfter: null,
              updatedAt: now,
            })
            .where(and(eq(tales.workId, row.targetId), guard)),
        ],
        pushes,
      };
  }
}

/** `POST /admin/reports/:id/resolve` (FR-ADMIN-02, FR-ADMIN-03), in one atomic batch. */
export async function resolveReport(
  db: Db,
  jobs: Queue<JobMessage>,
  admin: UserRow,
  reportId: string,
  input: ResolveReportInput,
  now: number,
): Promise<ReportAdmin> {
  const row = await reportRow(db, reportId);
  if (row.status !== "open") throw new AppError("REPORT_NOT_OPEN");
  const needsMember = input.resolution === "user_warned" || input.resolution === "user_suspended";
  const member = row.targetUserId
    ? await db.select().from(users).where(eq(users.id, row.targetUserId)).get()
    : undefined;
  if (needsMember && (!member || member.status === "deleted")) {
    throw new AppError("VALIDATION_FAILED", "This report has no member to warn or suspend.", {
      fieldErrors: { resolution: ["This report has no member to warn or suspend."] },
    });
  }
  if (input.resolution === "user_suspended" && member?.role === "admin") {
    throw new AppError("CANNOT_SUSPEND_ADMIN");
  }

  // Every statement runs only while the report is still open, so a lost race changes nothing.
  const open = sql`EXISTS (SELECT 1 FROM reports WHERE id = ${reportId} AND status = 'open')`;
  const statements: Statement[] = [];
  let pushes: JobMessage[] = [];
  const guarded: ReturnType<typeof guardedNotificationStatement>[] = [];
  if (input.resolution === "content_removed") {
    const removal = await removeContentStatements(db, admin, row, open, now);
    statements.push(...removal.statements);
    pushes = removal.pushes;
  }
  if (input.resolution === "user_warned" && member && input.warningText) {
    guarded.push(
      guardedNotificationStatement(
        db,
        {
          userId: member.id,
          type: "account_warning",
          data: { text: input.warningText },
          push: true,
        },
        open,
        now,
      ),
    );
  }
  if (input.resolution === "user_suspended" && member) {
    statements.push(
      db
        .update(users)
        .set({ status: "suspended", suspendedReason: input.note, updatedAt: now })
        .where(and(eq(users.id, member.id), eq(users.status, "active"), open)),
    );
  }
  if (input.resolution !== "dismissed" && row.reporterId) {
    guarded.push(
      guardedNotificationStatement(
        db,
        { userId: row.reporterId, type: "report_resolved", data: {}, push: false },
        open,
        now,
      ),
    );
  }
  statements.push(...guarded.map((g) => g.statement));
  statements.push(
    db.run(sql`INSERT INTO audit_log (id, actor_id, action, target_type, target_id, metadata, created_at)
      SELECT ${newId("aud", now)}, ${admin.id}, 'report.resolve', 'report', ${reportId},
        ${JSON.stringify({ resolution: input.resolution, targetType: row.targetType })}, ${now}
      WHERE ${open}`),
    db
      .update(reports)
      .set({
        status: input.resolution === "dismissed" ? "dismissed" : "actioned",
        resolution: input.resolution,
        resolutionNote: input.note,
        resolvedBy: admin.id,
        resolvedAt: now,
      })
      .where(and(eq(reports.id, reportId), eq(reports.status, "open"))),
  );
  await runBatch(db, statements);
  const after = await reportRow(db, reportId);
  if (after.resolvedBy !== admin.id || after.resolvedAt !== now)
    throw new AppError("REPORT_NOT_OPEN");
  await queueJobs(jobs, [...pushes, ...(await pushesForInserted(db, guarded))]);
  const [dto] = await toReportAdmins(db, [after]);
  if (!dto) throw new AppError("NOT_FOUND");
  return dto;
}

// ------------------------------------------------------------------- members

/** `GET /admin/users/:id` (§4.7.16). Deleted members are 404. */
export async function getAdminUser(db: Db, userId: string): Promise<AdminUser> {
  const row = await db
    .select({ user: users, stat: userStats })
    .from(users)
    .leftJoin(userStats, eq(userStats.userId, users.id))
    .where(eq(users.id, userId))
    .get();
  if (!row || row.user.status === "deleted" || !row.user.handle) throw new AppError("NOT_FOUND");
  const [copyCount, listingCount, tradeCount, reportCount, recent] = await db.batch([
    db.select({ n: count() }).from(copies).where(eq(copies.ownerId, userId)),
    db
      .select({ n: count() })
      .from(copies)
      .where(
        and(
          eq(copies.ownerId, userId),
          ne(copies.visibility, "private"),
          eq(copies.availability, "available"),
        ),
      ),
    db
      .select({ n: count() })
      .from(trades)
      .where(sql`${trades.sellerId} = ${userId} OR ${trades.buyerId} = ${userId}`),
    db.select({ n: count() }).from(reports).where(eq(reports.targetUserId, userId)),
    db
      .select()
      .from(reports)
      .where(eq(reports.targetUserId, userId))
      .orderBy(desc(reports.id))
      .limit(10),
  ]);
  const first = (rows: { n: number }[]) => rows[0]?.n ?? 0;
  return {
    user: {
      ...toUserPublic(row.user, row.stat ?? undefined),
      status: row.user.status,
      role: row.user.role,
      suspendedReason: row.user.suspendedReason,
    },
    counts: {
      copies: first(copyCount),
      listings: first(listingCount),
      trades: first(tradeCount),
      reportsAgainst: first(reportCount),
    },
    recentReports: await toReportAdmins(db, recent),
  };
}

/** `POST /admin/users/:id/suspend` and `/unsuspend` (FR-ADMIN-02, FR-ADMIN-03). */
export async function setSuspended(
  db: Db,
  admin: UserRow,
  userId: string,
  reason: string | null,
  now: number,
): Promise<void> {
  const user = await db.select().from(users).where(eq(users.id, userId)).get();
  if (!user || user.status === "deleted" || user.status === "pending_onboarding") {
    throw new AppError("NOT_FOUND");
  }
  if (reason !== null) {
    if (user.role === "admin") throw new AppError("CANNOT_SUSPEND_ADMIN");
    await runBatch(db, [
      db
        .update(users)
        .set({ status: "suspended", suspendedReason: reason, updatedAt: now })
        .where(eq(users.id, userId)),
      auditStatement(db, admin.id, "user.suspend", "user", userId, {}, now),
    ]);
    return;
  }
  if (user.status !== "suspended") throw new AppError("NOT_SUSPENDED");
  await runBatch(db, [
    db
      .update(users)
      .set({ status: "active", suspendedReason: null, updatedAt: now })
      .where(eq(users.id, userId)),
    auditStatement(db, admin.id, "user.unsuspend", "user", userId, {}, now),
  ]);
}

// ------------------------------------------------------------------- ops notices

async function adminIds(db: Db): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.status, "active")));
  return rows.map((row) => row.id);
}

/** §7.6: a dead-lettered job tells every admin (`ops_job_failed`). */
export async function notifyJobFailed(db: Db, jobType: string, now: number): Promise<void> {
  const items: NewNotification[] = (await adminIds(db)).map((userId) => ({
    userId,
    type: "ops_job_failed",
    data: { jobType },
    push: false,
  }));
  if (items.length) await runBatch(db, notificationStatements(db, items, now).statements);
}

/**
 * §7.6: admins hear when today's AI or email usage reaches 80% of its daily
 * budget (`ops_budget_warning`), at most once per budget a day. Run by the
 * 15-minute cron so the warning arrives while it still matters.
 */
export async function budgetWarnings(db: Db, config: AppConfig, now: number): Promise<number> {
  const candidates = [
    {
      budget: "AI",
      used: await getCounter(db, "ai_requests", now),
      limit: config.GEMINI_DAILY_REQUEST_BUDGET,
    },
    {
      budget: "Email",
      used: await getCounter(db, "emails_sent", now),
      limit: config.EMAIL_DAILY_BUDGET,
    },
  ].filter((u) => u.limit > 0 && u.used / u.limit >= 0.8);
  const due = [];
  for (const u of candidates) {
    if ((await getCounter(db, `budget_warned:${u.budget}`, now)) === 0) due.push(u);
  }
  if (due.length === 0) return 0;
  const admins = await adminIds(db);
  const items: NewNotification[] = due.flatMap((u) =>
    admins.map((userId) => ({
      userId,
      type: "ops_budget_warning" as const,
      data: { budget: u.budget, percent: Math.round((u.used / u.limit) * 100) },
      push: false,
    })),
  );
  await runBatch(db, [
    ...notificationStatements(db, items, now).statements,
    ...due.map((u) => incrementCounterStatement(db, `budget_warned:${u.budget}`, now)),
  ]);
  return due.length;
}

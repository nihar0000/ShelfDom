/**
 * Lending tracker (SPEC.md §2.3.15, §4.7.14, FR-LOAN-01 to 07, E-7.1 to E-7.4).
 * Creating and returning are guarded atomic batches: the loan row, the copy's
 * availability and the notification change together or not at all.
 */

import { and, desc, eq, inArray, isNotNull, lt, lte, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_TIME_ZONE } from "../../shared/constants.ts";
import { calendarDaysBetween, DAY_MS, fromIso, toIso } from "../../shared/dates.ts";
import { newId } from "../../shared/ids.ts";
import { VALIDATION_MESSAGES } from "../../shared/schemas/common.ts";
import type { LoanSummary } from "../../shared/schemas/library.ts";
import {
  type CreateLoanInput,
  LOAN_DUE_MAX_DAYS,
  LOAN_REMINDER_REPEAT_DAYS,
  type Loan,
  type LoanListQuery,
  type PatchLoanInput,
} from "../../shared/schemas/loans.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import { copies, loans, users, works } from "../db/schema.ts";
import { inList } from "../db/sql.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";
import { assertNotBlocked } from "./blocks.ts";
import { toWorkDto } from "./catalog/works-repo.ts";
import { closeOffersStatements } from "./marketplace/offers.ts";
import {
  guardedNotificationStatement,
  type NewNotification,
  notificationStatements,
  pushesForInserted,
  queueJobs,
} from "./notifications.ts";
import { loadUsersPublic } from "./profile.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;
type LoanRow = typeof loans.$inferSelect;
type UserRow = typeof users.$inferSelect;

/** FR-LOAN-07: free-text borrower names are erased this long after return. */
export const BORROWER_NAME_RETENTION_MS = 365 * DAY_MS;
/** shortcut: reminders handle at most 100 loans per morning run; raise if a run ever fills up. */
const REMINDER_MAX_PER_RUN = 100;

const listCursor = z.object({ t: z.number().int(), id: z.string() });

/** E-7.4: overdue once the due date (Toronto calendar day) has passed. */
export function isOverdue(loan: Pick<LoanRow, "status" | "dueAt">, now: number): boolean {
  return (
    loan.status === "active" &&
    loan.dueAt !== null &&
    calendarDaysBetween(loan.dueAt, now, DEFAULT_TIME_ZONE) >= 1
  );
}

/** FR-LOAN-01: a due date from tomorrow to 365 days ahead, in Toronto dates. */
function parseDueAt(value: string | null | undefined, now: number): number | null | undefined {
  if (value === undefined || value === null) return value;
  const due = fromIso(value);
  const days = due === null ? Number.NaN : calendarDaysBetween(now, due, DEFAULT_TIME_ZONE);
  if (due === null || !(days >= 1 && days <= LOAN_DUE_MAX_DAYS)) {
    throw new AppError("VALIDATION_FAILED", undefined, [
      { path: "dueAt", message: VALIDATION_MESSAGES.loanDue },
    ]);
  }
  return due;
}

// ------------------------------------------------------------------- read

interface LoanWithRefs {
  loan: LoanRow;
  copyId: string;
  work: typeof works.$inferSelect;
}

function selectLoans(db: Db) {
  return db
    .select({ loan: loans, copyId: copies.id, work: works })
    .from(loans)
    .innerJoin(copies, eq(copies.id, loans.copyId))
    .innerJoin(works, eq(works.id, copies.workId));
}

async function toLoanDtos(
  db: Db,
  config: CoversConfig,
  rows: readonly LoanWithRefs[],
  viewerId: string,
  now: number,
): Promise<Loan[]> {
  const person = await loadUsersPublic(
    db,
    rows.flatMap((row) => [row.loan.lenderId, row.loan.borrowerUserId]),
  );
  return rows.map(({ loan, copyId, work }) => {
    const role = loan.lenderId === viewerId ? "lender" : "borrower";
    return {
      id: loan.id,
      copy: { id: copyId, work: toWorkDto(config, work) },
      role,
      lender: person(loan.lenderId),
      borrower:
        loan.borrowerUserId !== null
          ? { kind: "member", user: person(loan.borrowerUserId) }
          : // FR-LOAN-07: a free-text name is only ever shown to its lender.
            { kind: "name", name: loan.borrowerName ?? "" },
      dueAt: loan.dueAt === null ? null : toIso(loan.dueAt),
      // The note is the lender's own; the borrower doesn't see it.
      note: role === "lender" ? loan.note : null,
      status: loan.status,
      overdue: isOverdue(loan, now),
      lentAt: toIso(loan.lentAt),
      returnedAt: loan.returnedAt === null ? null : toIso(loan.returnedAt),
    };
  });
}

/** `GET /loans` (FR-LOAN-03, FR-LOAN-06): newest first, by role and status. */
export async function listLoans(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  query: LoanListQuery,
  now: number,
): Promise<Page<Loan>> {
  const filters: SQL[] = [
    query.role === "lender" ? eq(loans.lenderId, user.id) : eq(loans.borrowerUserId, user.id),
    eq(loans.status, query.status),
  ];
  if (query.cursor) {
    const c = decodeCursor(listCursor, query.cursor);
    filters.push(sql`(${loans.lentAt}, ${loans.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await selectLoans(db)
    .where(and(...filters))
    .orderBy(desc(loans.lentAt), desc(loans.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const dtos = await toLoanDtos(db, config, page, user.id, now);
  return toPage(
    rows,
    query.limit,
    (row) => dtos[page.indexOf(row)] as Loan,
    (row) => ({ t: row.loan.lentAt, id: row.loan.id }),
  );
}

async function lenderLoan(db: Db, lenderId: string, loanId: string): Promise<LoanRow> {
  const loan = await db
    .select()
    .from(loans)
    .where(and(eq(loans.id, loanId), eq(loans.lenderId, lenderId)))
    .get();
  if (!loan) throw new AppError("NOT_FOUND");
  return loan;
}

async function loanDto(
  db: Db,
  config: CoversConfig,
  viewerId: string,
  loanId: string,
  now: number,
): Promise<Loan> {
  const row = await selectLoans(db).where(eq(loans.id, loanId)).get();
  if (!row) throw new AppError("NOT_FOUND");
  const [dto] = await toLoanDtos(db, config, [row], viewerId, now);
  if (!dto) throw new AppError("NOT_FOUND");
  return dto;
}

/** `activeLoan` on library cards and the copy page (§4.3 `LoanSummary`). */
export async function withActiveLoans<T extends { id: string; availability: string }>(
  db: Db,
  items: T[],
  now: number,
): Promise<(T & { activeLoan: LoanSummary | null })[]> {
  const lentIds = items.filter((item) => item.availability === "lent").map((item) => item.id);
  const byCopy = new Map<string, LoanSummary>();
  if (lentIds.length > 0) {
    const rows = await db
      .select({ loan: loans, handle: users.handle })
      .from(loans)
      .leftJoin(users, eq(users.id, loans.borrowerUserId))
      .where(and(inList(loans.copyId, lentIds), eq(loans.status, "active")));
    for (const { loan, handle } of rows) {
      byCopy.set(loan.copyId, {
        id: loan.id,
        borrowerLabel: loan.borrowerUserId
          ? handle
            ? `@${handle}`
            : "Former member"
          : (loan.borrowerName ?? ""),
        dueAt: loan.dueAt === null ? null : toIso(loan.dueAt),
        overdue: isOverdue(loan, now),
      });
    }
  }
  return items.map((item) => ({ ...item, activeLoan: byCopy.get(item.id) ?? null }));
}

/** The copy page's `loanHistory`: the last 5 loans of one of the lender's copies. */
export async function loanHistoryFor(
  db: Db,
  config: CoversConfig,
  lenderId: string,
  copyId: string,
  now: number,
): Promise<Loan[]> {
  const rows = await selectLoans(db)
    .where(and(eq(loans.copyId, copyId), eq(loans.lenderId, lenderId)))
    .orderBy(desc(loans.lentAt), desc(loans.id))
    .limit(5);
  return toLoanDtos(db, config, rows, lenderId, now);
}

// ------------------------------------------------------------------- write

/** `POST /loans` (FR-LOAN-01 to 03, E-7.1 to E-7.3). */
export async function createLoan(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  lender: UserRow,
  input: CreateLoanInput,
  now: number,
): Promise<Loan> {
  const copy = await db
    .select()
    .from(copies)
    .where(and(eq(copies.id, input.copyId), eq(copies.ownerId, lender.id)))
    .get();
  if (!copy || copy.availability === "removed") throw new AppError("NOT_FOUND");
  if (copy.availability !== "available") throw new AppError("COPY_NOT_AVAILABLE");
  const dueAt = parseDueAt(input.dueAt, now) ?? null;

  let borrowerId: string | null = null;
  if (input.borrowerHandle !== undefined) {
    const borrower = await db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.handle, input.borrowerHandle))
      .get();
    if (borrower?.status !== "active" || borrower.id === lender.id)
      throw new AppError("BORROWER_NOT_FOUND");
    await assertNotBlocked(db, lender.id, borrower.id);
    borrowerId = borrower.id;
  }

  const id = newId("lon", now);
  const created = sql`EXISTS (SELECT 1 FROM loans WHERE id = ${id})`;
  const notice: NewNotification | null = borrowerId
    ? {
        userId: borrowerId,
        type: "loan_created",
        data: { workId: copy.workId, actorId: lender.id, date: dueAt },
        push: true,
      }
    : null;
  const notified = notice ? guardedNotificationStatement(db, notice, created, now) : null;
  // E-7.2: listed copies stop taking offers.
  const closing = await closeOffersStatements(db, [copy.id], lender.id, now);
  await runBatch(db, [
    // FR-LOAN-02: only an `available` copy can be lent, checked when the batch runs.
    db.run(sql`
      INSERT INTO loans (id, copy_id, lender_id, borrower_user_id, borrower_name, due_at, note,
        status, lent_at, reminder_count, created_at, updated_at)
      SELECT ${id}, ${copy.id}, ${lender.id}, ${borrowerId}, ${input.borrowerName ?? null},
        ${dueAt}, ${input.note || null}, 'active', ${now}, 0, ${now}, ${now}
      WHERE EXISTS (SELECT 1 FROM copies WHERE id = ${copy.id} AND availability = 'available')`),
    db.run(
      sql`UPDATE copies SET availability = 'lent', updated_at = ${now} WHERE id = ${copy.id} AND ${created}`,
    ),
    ...closing.statements,
    ...(notified ? [notified.statement] : []),
  ]);
  const inserted = await db.select({ id: loans.id }).from(loans).where(eq(loans.id, id)).get();
  if (!inserted) throw new AppError("COPY_NOT_AVAILABLE");
  await queueJobs(jobs, [
    ...closing.pushes,
    ...(notified ? await pushesForInserted(db, [notified]) : []),
  ]);
  return loanDto(db, config, lender.id, id, now);
}

/** `PATCH /loans/:id`: a new due date restarts the reminders. */
export async function patchLoan(
  db: Db,
  config: CoversConfig,
  lender: UserRow,
  loanId: string,
  input: PatchLoanInput,
  now: number,
): Promise<Loan> {
  const loan = await lenderLoan(db, lender.id, loanId);
  if (loan.status !== "active") throw new AppError("LOAN_NOT_ACTIVE");
  const dueAt = parseDueAt(input.dueAt, now);
  await db
    .update(loans)
    .set({
      ...(dueAt !== undefined ? { dueAt, reminderCount: 0, lastReminderAt: null } : {}),
      ...(input.note !== undefined ? { note: input.note || null } : {}),
      updatedAt: now,
    })
    .where(eq(loans.id, loan.id));
  return loanDto(db, config, lender.id, loan.id, now);
}

/** `POST /loans/:id/return` (FR-LOAN-05). */
export async function returnLoan(
  db: Db,
  config: CoversConfig,
  lender: UserRow,
  loanId: string,
  now: number,
): Promise<Loan> {
  const loan = await lenderLoan(db, lender.id, loanId);
  if (loan.status !== "active") throw new AppError("LOAN_NOT_ACTIVE");
  const done = sql`EXISTS (SELECT 1 FROM loans WHERE id = ${loan.id} AND status = 'returned' AND returned_at = ${now})`;
  const copy = await db
    .select({ workId: copies.workId })
    .from(copies)
    .where(eq(copies.id, loan.copyId))
    .get();
  const notified = loan.borrowerUserId
    ? guardedNotificationStatement(
        db,
        {
          userId: loan.borrowerUserId,
          type: "loan_returned",
          data: { workId: copy?.workId, actorId: lender.id },
          push: false,
        },
        done,
        now,
      )
    : null;
  await runBatch(db, [
    db
      .update(loans)
      .set({ status: "returned", returnedAt: now, updatedAt: now })
      .where(and(eq(loans.id, loan.id), eq(loans.status, "active"))),
    db.run(
      sql`UPDATE copies SET availability = 'available', updated_at = ${now} WHERE id = ${loan.copyId} AND availability = 'lent' AND ${done}`,
    ),
    ...(notified ? [notified.statement] : []),
  ]);
  const applied = await db
    .select({ id: loans.id })
    .from(loans)
    .where(and(eq(loans.id, loan.id), done))
    .get();
  if (!applied) throw new AppError("LOAN_NOT_ACTIVE");
  return loanDto(db, config, lender.id, loan.id, now);
}

/** `DELETE /loans/:id`: only a returned loan can be removed from history. */
export async function deleteLoan(db: Db, lenderId: string, loanId: string): Promise<void> {
  const loan = await lenderLoan(db, lenderId, loanId);
  if (loan.status === "active") throw new AppError("LOAN_ACTIVE");
  await db.delete(loans).where(eq(loans.id, loan.id));
}

// ------------------------------------------------------------------- jobs

/**
 * FR-LOAN-04 (morning cron): on the due date (Toronto) the lender gets
 * `loan_due` and a member borrower `loan_due_borrower`; once more 7 days later.
 */
export async function loanReminders(
  db: Db,
  jobs: Queue<JobMessage>,
  now: number,
): Promise<{ reminded: number }> {
  const candidates = await db
    .select({ loan: loans, workId: copies.workId })
    .from(loans)
    .innerJoin(copies, eq(copies.id, loans.copyId))
    .where(
      and(
        eq(loans.status, "active"),
        isNotNull(loans.dueAt),
        lte(loans.dueAt, now + DAY_MS),
        lt(loans.reminderCount, 2),
      ),
    )
    .orderBy(loans.dueAt)
    .limit(REMINDER_MAX_PER_RUN);
  const due = candidates.filter(({ loan }) => {
    const days = calendarDaysBetween(loan.dueAt ?? now, now, DEFAULT_TIME_ZONE);
    return loan.reminderCount === 0 ? days >= 0 : days >= LOAN_REMINDER_REPEAT_DAYS;
  });
  if (due.length === 0) return { reminded: 0 };

  const items: NewNotification[] = due.flatMap(({ loan, workId }) => [
    {
      userId: loan.lenderId,
      type: "loan_due",
      data: {
        workId,
        actorId: loan.borrowerUserId ?? undefined,
        ...(loan.borrowerName ? { borrowerName: loan.borrowerName } : {}),
        date: loan.lentAt,
      },
      push: true,
    },
    ...(loan.borrowerUserId
      ? [
          {
            userId: loan.borrowerUserId,
            type: "loan_due_borrower" as const,
            data: { workId, actorId: loan.lenderId, date: loan.lentAt },
            push: true,
          },
        ]
      : []),
  ]);
  // The count and the notifications change together, so a failed run retries cleanly.
  const { statements, pushes } = notificationStatements(db, items, now);
  await runBatch(db, [
    db
      .update(loans)
      .set({ reminderCount: sql`${loans.reminderCount} + 1`, lastReminderAt: now })
      .where(
        inArray(
          loans.id,
          due.map(({ loan }) => loan.id),
        ),
      ),
    ...statements,
  ]);
  await queueJobs(jobs, pushes);
  return { reminded: due.length };
}

/** FR-LOAN-07 (maintenance): erase free-text borrower names 12 months after return. */
export async function eraseOldBorrowerNames(db: Db, now: number): Promise<number> {
  const erased = await db
    .update(loans)
    .set({ borrowerName: null })
    .where(
      and(
        eq(loans.status, "returned"),
        isNotNull(loans.borrowerName),
        lte(loans.returnedAt, now - BORROWER_NAME_RETENTION_MS),
      ),
    )
    .returning({ id: loans.id });
  return erased.length;
}

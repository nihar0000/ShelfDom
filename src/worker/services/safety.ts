/**
 * Reports and blocks (SPEC.md §4.7.15, FR-SAFE-01 to 03, R-6).
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import type { UserPublic } from "../../shared/schemas/me.ts";
import type { CreateReportInput } from "../../shared/schemas/safety.ts";
import type { Db } from "../db/client.ts";
import {
  blocks,
  conversations,
  copies,
  messages,
  reports,
  reviews,
  type UserRow,
  userStats,
  users,
} from "../db/schema.ts";
import { isUniqueViolation } from "../db/sql.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";
import { toUserPublic } from "./profile.ts";

/**
 * The member a report is about, if the reporter can see the target
 * (FR-SAFE-01): their own messages and conversations only, any live copy or
 * review, any member who isn't deleted.
 */
async function reportedUserId(
  db: Db,
  reporterId: string,
  input: CreateReportInput,
): Promise<string | null> {
  switch (input.targetType) {
    case "user": {
      const row = await db
        .select({ id: users.id, status: users.status })
        .from(users)
        .where(eq(users.id, input.targetId))
        .get();
      return row && row.status !== "deleted" && row.id !== reporterId ? row.id : null;
    }
    case "copy": {
      const row = await db
        .select({ ownerId: copies.ownerId, availability: copies.availability })
        .from(copies)
        .where(eq(copies.id, input.targetId))
        .get();
      return row && row.availability !== "removed" && row.ownerId !== reporterId
        ? row.ownerId
        : null;
    }
    case "message": {
      const row = await db
        .select({ senderId: messages.senderId })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            eq(messages.id, input.targetId),
            sql`(${conversations.sellerId} = ${reporterId} OR ${conversations.buyerId} = ${reporterId})`,
          ),
        )
        .get();
      return row?.senderId && row.senderId !== reporterId ? row.senderId : null;
    }
    case "review": {
      const row = await db
        .select({ reviewerId: reviews.reviewerId, removedAt: reviews.removedAt })
        .from(reviews)
        .where(eq(reviews.id, input.targetId))
        .get();
      return row && row.removedAt === null && row.reviewerId !== reporterId ? row.reviewerId : null;
    }
  }
}

/** `POST /reports` (FR-SAFE-01, FR-SAFE-02). */
export async function createReport(
  db: Db,
  reporter: UserRow,
  input: CreateReportInput,
  now: number,
): Promise<{ id: string }> {
  const targetUserId = await reportedUserId(db, reporter.id, input);
  if (!targetUserId) throw new AppError("NOT_FOUND");
  const id = newId("rpt", now);
  try {
    await db.insert(reports).values({
      id,
      reporterId: reporter.id,
      targetType: input.targetType,
      targetId: input.targetId,
      targetUserId,
      reason: input.reason,
      details: input.details ? input.details : null,
      createdAt: now,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("REPORT_DUPLICATE");
    throw error;
  }
  return { id };
}

async function memberByHandle(db: Db, handle: string): Promise<UserRow> {
  const row = await db.select().from(users).where(eq(users.handle, handle)).get();
  if (!row || row.status === "deleted" || row.status === "pending_onboarding")
    throw new AppError("NOT_FOUND");
  return row;
}

/** `POST /blocks` (FR-SAFE-03). Blocking twice is harmless. */
export async function blockMember(
  db: Db,
  blocker: UserRow,
  handle: string,
  now: number,
): Promise<void> {
  const target = await memberByHandle(db, handle);
  if (target.id === blocker.id) throw new AppError("CANNOT_BLOCK_SELF");
  await db
    .insert(blocks)
    .values({ blockerId: blocker.id, blockedId: target.id, createdAt: now })
    .onConflictDoNothing();
}

/** `DELETE /blocks/:handle`; unknown handles and missing blocks are a no-op. */
export async function unblockMember(db: Db, blocker: UserRow, handle: string): Promise<void> {
  const target = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.handle, handle))
    .get();
  if (!target) return;
  await db
    .delete(blocks)
    .where(and(eq(blocks.blockerId, blocker.id), eq(blocks.blockedId, target.id)));
}

const blockCursor = z.object({ t: z.number().int(), id: z.string() });

/** `GET /blocks`: members I blocked, newest first. */
export async function listBlocks(
  db: Db,
  blockerId: string,
  query: { limit: number; cursor?: string | undefined },
): Promise<Page<UserPublic>> {
  const filters = [eq(blocks.blockerId, blockerId)];
  if (query.cursor) {
    const c = decodeCursor(blockCursor, query.cursor);
    filters.push(sql`(${blocks.createdAt}, ${blocks.blockedId}) < (${c.t}, ${c.id})`);
  }
  const rows = await db
    .select({ block: blocks, user: users, stat: userStats })
    .from(blocks)
    .innerJoin(users, eq(users.id, blocks.blockedId))
    .leftJoin(userStats, eq(userStats.userId, blocks.blockedId))
    .where(and(...filters))
    .orderBy(desc(blocks.createdAt), desc(blocks.blockedId))
    .limit(query.limit + 1);
  return toPage(
    rows,
    query.limit,
    (row) => toUserPublic(row.user, row.stat ?? undefined),
    (row) => ({ t: row.block.createdAt, id: row.block.blockedId }),
  );
}

/**
 * Block lookups (SPEC.md FR-SAFE-03, FR-LIST-06, E-6.11). A block in either
 * direction hides listings both ways and refuses offers and messages.
 */
import { and, eq, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { blocks } from "../db/schema.ts";
import { AppError } from "../lib/app-error.ts";

/** Everyone `userId` blocked or was blocked by. */
export async function blockedEitherWay(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ blocker: blocks.blockerId, blocked: blocks.blockedId })
    .from(blocks)
    .where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)));
  return new Set(rows.map((row) => (row.blocker === userId ? row.blocked : row.blocker)));
}

export async function isBlockedEitherWay(db: Db, a: string, b: string): Promise<boolean> {
  const row = await db
    .select({ blocker: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
        and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
      ),
    )
    .limit(1)
    .get();
  return row !== undefined;
}

export async function assertNotBlocked(db: Db, a: string, b: string): Promise<void> {
  if (await isBlockedEitherWay(db, a, b)) throw new AppError("BLOCKED");
}

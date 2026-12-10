/**
 * Atomic batch helper (SPEC.md §3.8 rule 4): multi-row writes go through one
 * `db.batch()`, which D1 runs as a single transaction (all or nothing).
 */
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "./client.ts";

type Statement = BatchItem<"sqlite">;

/** Run the statements atomically; an empty list is a no-op. */
export async function runBatch(db: Db, statements: readonly Statement[]): Promise<void> {
  const [first, ...rest] = statements;
  if (!first) return;
  await db.batch([first, ...rest]);
}

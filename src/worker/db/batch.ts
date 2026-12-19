/**
 * Atomic batch helper (SPEC.md §3.8 rule 4): multi-row writes go through one
 * D1 batch, which runs as a single transaction (all or nothing).
 */
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "./client.ts";

export type Statement = BatchItem<"sqlite">;
/** What drizzle's own batch calls on every item (internal API, stable across 0.x). */
interface Preparable {
  _prepare(): { getQuery(): { sql: string; params: unknown[] } };
}

/** Run the statements atomically; an empty list is a no-op. */
export async function runBatch(db: Db, statements: readonly Statement[]): Promise<void> {
  if (statements.length === 0) return;
  // Bound through D1 directly: drizzle's own batch (0.45) can't bind the
  // parameters of `db.run(sql)` items, which the guarded statements rely on.
  await db.$client.batch(
    statements.map((statement) => {
      const { sql, params } = (statement as unknown as Preparable)._prepare().getQuery();
      return db.$client.prepare(sql).bind(...params);
    }),
  );
}

/**
 * Platform-wide daily counters in `daily_counters` (SPEC.md §4.4.5, §6.6):
 * `ai_requests`, `ai_scan`, `ai_tale`, `emails_sent`, `affiliate_click:<retailer>`.
 * Day buckets are UTC days since the epoch (§4.1).
 */
import { and, eq, sql } from "drizzle-orm";
import { dayBucket } from "../../shared/dates.ts";
import type { Db } from "../db/client.ts";
import { dailyCounters } from "../db/schema.ts";

export type CounterKey =
  | "ai_requests"
  | "ai_scan"
  | "ai_tale"
  | "emails_sent"
  | `affiliate_click:${string}`
  /** One per member and day: stops a retried `email.send` from sending a second digest. */
  | `digest_sent:${string}`
  /** Once per budget and day: the admin `ops_budget_warning` was sent. */
  | `budget_warned:${string}`;

export async function getCounter(db: Db, key: CounterKey, now: number): Promise<number> {
  const row = await db
    .select({ count: dailyCounters.count })
    .from(dailyCounters)
    .where(and(eq(dailyCounters.day, dayBucket(now)), eq(dailyCounters.key, key)))
    .get();
  return row?.count ?? 0;
}

/** An upsert that adds `by` to today's counter; usable inside a batch. */
export function incrementCounterStatement(db: Db, key: CounterKey, now: number, by = 1) {
  return db
    .insert(dailyCounters)
    .values({ day: dayBucket(now), key, count: by })
    .onConflictDoUpdate({
      target: [dailyCounters.day, dailyCounters.key],
      set: { count: sql`${dailyCounters.count} + ${by}` },
    });
}

export async function incrementCounter(
  db: Db,
  key: CounterKey,
  now: number,
  by = 1,
): Promise<void> {
  await incrementCounterStatement(db, key, now, by);
}

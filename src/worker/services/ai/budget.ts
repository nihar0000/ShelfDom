/**
 * Platform-wide daily AI budget (SPEC.md FR-SCAN-04, §6.6, §6.11.8): at most
 * `GEMINI_DAILY_REQUEST_BUDGET` Gemini requests per UTC day, shared by scans and
 * Tales. Every HTTP attempt (including the retry) counts as one request.
 */
import { sql } from "drizzle-orm";
import { DAY_MS, dayBucket } from "../../../shared/dates.ts";
import type { Db } from "../../db/client.ts";
import { dailyCounters } from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { getCounter, incrementCounterStatement } from "../counters.ts";

export type AiPurpose = "scan" | "tale";

/** Next 00:00 UTC after `now` (quota and budget reset time, E-2.6, E-2.7). */
export function nextUtcMidnight(now: number): number {
  return (dayBucket(now) + 1) * DAY_MS;
}

export async function aiBudgetAvailable(
  db: Db,
  config: Pick<AppConfig, "GEMINI_DAILY_REQUEST_BUDGET">,
  now: number,
): Promise<boolean> {
  return (await getCounter(db, "ai_requests", now)) < config.GEMINI_DAILY_REQUEST_BUDGET;
}

/**
 * Atomically take one request from today's budget. Returns false when the
 * budget is used up (the conditional upsert changes nothing then).
 */
export async function reserveAiRequest(
  db: Db,
  config: Pick<AppConfig, "GEMINI_DAILY_REQUEST_BUDGET">,
  now: number,
  purpose: AiPurpose,
): Promise<boolean> {
  const day = dayBucket(now);
  const reserved = await db
    .insert(dailyCounters)
    .values({ day, key: "ai_requests", count: 1 })
    .onConflictDoUpdate({
      target: [dailyCounters.day, dailyCounters.key],
      set: { count: sql`${dailyCounters.count} + 1` },
      setWhere: sql`${dailyCounters.count} < ${config.GEMINI_DAILY_REQUEST_BUDGET}`,
    })
    .returning({ count: dailyCounters.count });
  if (reserved.length === 0) return false;
  await incrementCounterStatement(db, purpose === "scan" ? "ai_scan" : "ai_tale", now);
  return true;
}

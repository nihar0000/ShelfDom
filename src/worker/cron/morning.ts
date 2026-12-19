/**
 * Morning, 14:00 UTC (SPEC.md §4.8): trade reminders, auto-complete and the
 * unconfirmed timeout. Loan reminders and digests join this schedule in M5.
 */
import type { Db } from "../db/client.ts";
import type { JobMessage } from "../jobs/messages.ts";
import type { Logger } from "../lib/logger.ts";
import { tradeHousekeeping } from "../services/marketplace/trades.ts";

export async function morning(
  db: Db,
  jobs: Queue<JobMessage>,
  now: number,
  logger: Logger,
): Promise<void> {
  const trades = await tradeHousekeeping(db, jobs, now);
  logger.info("cron_morning", trades);
}

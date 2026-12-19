/**
 * Morning, 14:00 UTC (SPEC.md §4.8): trade reminders, auto-complete and the
 * unconfirmed timeout, loan reminders (FR-LOAN-04) and digests (FR-NOTIF-04).
 */
import type { Db } from "../db/client.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import type { Logger } from "../lib/logger.ts";
import { queueDigests } from "../services/digest.ts";
import { loanReminders } from "../services/loans.ts";
import { tradeHousekeeping } from "../services/marketplace/trades.ts";

export async function morning(
  db: Db,
  config: AppConfig,
  jobs: Queue<JobMessage>,
  now: number,
  logger: Logger,
): Promise<void> {
  const trades = await tradeHousekeeping(db, jobs, now);
  const loans = await loanReminders(db, jobs, now);
  const digests = await queueDigests(db, config, jobs, now);
  logger.info("cron_morning", { ...trades, ...loans, digests });
}

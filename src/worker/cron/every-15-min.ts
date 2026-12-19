/**
 * Every 15 minutes (SPEC.md §4.8): scans stuck in `extracting` for more than
 * 10 minutes become `failed`; pending offers past `expires_at` become `expired`.
 */
import type { Db } from "../db/client.ts";
import type { Logger } from "../lib/logger.ts";
import { expireOffers } from "../services/marketplace/offers.ts";
import { expireStuckScans } from "../services/scans.ts";

export async function every15Min(db: Db, now: number, logger: Logger): Promise<void> {
  const failedScans = await expireStuckScans(db, now);
  const expiredOffers = await expireOffers(db, now);
  logger.info("cron_every_15_min", { failedScans, expiredOffers });
}

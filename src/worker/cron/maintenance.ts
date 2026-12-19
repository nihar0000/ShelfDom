/**
 * Maintenance, 07:30 UTC, silent (SPEC.md §4.8): retention deletes, expiring
 * unconfirmed scans, erasing old borrower names (FR-LOAN-07) and queueing the
 * Crest jobs (FR-CREST-05, 07). Account purge joins in M5 slice 4.
 */
import { sql } from "drizzle-orm";
import { DAY_MS, dayBucket, HOUR_MS } from "../../shared/dates.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import type { JobMessage } from "../jobs/messages.ts";
import type { Logger } from "../lib/logger.ts";
import { CREST_RECOMPUTE_BATCH, dirtyCrestMembers } from "../services/crest.ts";
import { eraseOldBorrowerNames } from "../services/loans.ts";
import { queueJobs } from "../services/notifications.ts";

/** shortcut: at most 1,000 dirty Crests per night (40 jobs); the rest wait a day. Raise past ~1,000 daily active members. */
const CREST_DIRTY_MAX = 1000;

export async function maintenance(
  db: Db,
  jobs: Queue<JobMessage>,
  now: number,
  logger: Logger,
): Promise<void> {
  await runBatch(db, [
    db.run(sql`DELETE FROM sessions WHERE expires_at < ${now}`),
    db.run(sql`DELETE FROM email_tokens WHERE created_at < ${now - 24 * HOUR_MS}`),
    db.run(sql`DELETE FROM notifications WHERE created_at < ${now - 90 * DAY_MS}`),
    db.run(sql`DELETE FROM copy_views WHERE day < ${dayBucket(now) - 30}`),
    db.run(sql`DELETE FROM idempotency_keys WHERE created_at < ${now - 24 * HOUR_MS}`),
    db.run(sql`UPDATE scans SET status = 'expired', updated_at = ${now}
      WHERE status IN ('resolving', 'ready') AND created_at < ${now - 30 * DAY_MS}`),
    db.run(
      sql`DELETE FROM scan_items WHERE scan_id IN (SELECT id FROM scans WHERE status = 'expired')`,
    ),
  ]);
  const borrowerNamesErased = await eraseOldBorrowerNames(db, now);

  const dirty = await dirtyCrestMembers(db, CREST_DIRTY_MAX);
  const crestJobs: JobMessage[] = [];
  for (let i = 0; i < dirty.length; i += CREST_RECOMPUTE_BATCH) {
    crestJobs.push({
      type: "crest.recompute",
      v: 1,
      userIds: dirty.slice(i, i + CREST_RECOMPUTE_BATCH),
    });
  }
  // Percentiles run after tonight's recomputes in the same queue; a day's lag is fine (FR-CREST-05).
  await queueJobs(jobs, [...crestJobs, { type: "crest.percentiles", v: 1 }]);
  logger.info("cron_maintenance", { borrowerNamesErased, crestJobs: crestJobs.length });
}

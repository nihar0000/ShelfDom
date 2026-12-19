/**
 * Maintenance, 07:30 UTC, silent (SPEC.md §4.8): retention deletes, expiring
 * unconfirmed scans, erasing old borrower names (FR-LOAN-07) and queueing the
 * Crest jobs (FR-CREST-05, 07) and account purges (§6.11.6).
 */
import { and, eq, lte, ne, sql } from "drizzle-orm";
import { ACCOUNT_PURGE_DAYS } from "../../shared/constants.ts";
import { DAY_MS, dayBucket, HOUR_MS } from "../../shared/dates.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import { users } from "../db/schema.ts";
import type { JobMessage } from "../jobs/messages.ts";
import type { Logger } from "../lib/logger.ts";
import { CREST_RECOMPUTE_BATCH, dirtyCrestMembers } from "../services/crest.ts";
import { eraseOldBorrowerNames } from "../services/loans.ts";
import { queueJobs } from "../services/notifications.ts";
import { DELETED_USER_ID } from "../services/privacy.ts";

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
  // §6.11.6: members deleted at least 30 days ago.
  // shortcut: at most 100 purges a night; raise it if deletions ever outpace that.
  const purgeDue = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.status, "deleted"),
        lte(users.deletedAt, now - ACCOUNT_PURGE_DAYS * DAY_MS),
        ne(users.id, DELETED_USER_ID),
      ),
    )
    .limit(100);
  // Percentiles run after tonight's recomputes in the same queue; a day's lag is fine (FR-CREST-05).
  await queueJobs(jobs, [
    ...crestJobs,
    { type: "crest.percentiles", v: 1 },
    ...purgeDue.map(({ id }) => ({ type: "account.purge", v: 1, userId: id }) as const),
  ]);
  logger.info("cron_maintenance", {
    borrowerNamesErased,
    crestJobs: crestJobs.length,
    purges: purgeDue.length,
  });
}

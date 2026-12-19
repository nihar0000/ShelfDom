/**
 * Queue consumer for `shelfdom-jobs` (SPEC.md §4.8). Messages are validated,
 * dispatched by `type`, acknowledged on success and retried on failure (the
 * queue moves a message to the dead-letter queue after 3 retries). Messages on
 * the dead-letter queue are logged (type only) and acknowledged.
 */
import { createDb } from "../db/client.ts";
import { type Bindings, loadConfig } from "../env.ts";
import { createLogger } from "../lib/logger.ts";
import { SubrequestBudget } from "../lib/upstream.ts";
import { userHash } from "../middleware/session.ts";
import { recomputeCrests, recomputePercentiles } from "../services/crest.ts";
import { sendDigest } from "../services/digest.ts";
import { runWantedMatch } from "../services/marketplace/wanted-matcher.ts";
import { notifyJobFailed } from "../services/moderation.ts";
import { purgeAccount } from "../services/privacy.ts";
import { runPushSend } from "../services/push/subscriptions.ts";
import { jobMessageSchema } from "./messages.ts";
import { handleScanResolve } from "./scan-resolve.ts";
import { handleTaleGenerate } from "./tale-generate.ts";

/** Workers Free allows 50 subrequests per invocation; keep a margin for re-queueing. */
export const QUEUE_SUBREQUEST_BUDGET = 45;

export async function handleQueue(
  batch: MessageBatch<unknown>,
  env: Bindings,
  clock: () => number = Date.now,
): Promise<void> {
  const logger = createLogger({ queue: batch.queue });
  if (batch.queue.endsWith("-dlq")) {
    for (const message of batch.messages) {
      const parsed = jobMessageSchema.safeParse(message.body);
      const type = parsed.success ? parsed.data.type : "invalid";
      logger.error("job_dead_lettered", { type, attempts: message.attempts });
      // §7.6: admins get an `ops_job_failed` notice; a failure here must not loop the DLQ.
      try {
        await notifyJobFailed(createDb(env.DB), type, clock());
      } catch (error) {
        logger.error("ops_notice_failed", { error });
      }
      message.ack();
    }
    return;
  }

  const config = loadConfig(env, logger);
  const db = createDb(env.DB);
  const budget = new SubrequestBudget(QUEUE_SUBREQUEST_BUDGET);
  for (const message of batch.messages) {
    const parsed = jobMessageSchema.safeParse(message.body);
    if (!parsed.success) {
      logger.error("job_invalid", { attempts: message.attempts });
      message.ack();
      continue;
    }
    const job = parsed.data;
    try {
      switch (job.type) {
        case "scan.resolve":
          await handleScanResolve(env, db, config, job, clock(), budget);
          break;
        case "wanted.match":
          await runWantedMatch(db, env.JOBS, job.copyId, clock());
          break;
        case "push.send":
          await runPushSend(db, config, job, clock(), budget);
          break;
        case "tale.generate":
          await handleTaleGenerate(db, config, job.workId, clock, logger, budget);
          break;
        case "crest.recompute":
          await recomputeCrests(db, env.JOBS, job.userIds, clock());
          break;
        case "crest.percentiles":
          await recomputePercentiles(db);
          break;
        case "email.send":
          await sendDigest(db, config, job.userId, logger, clock());
          break;
        case "account.purge":
          await purgeAccount(
            db,
            job.userId,
            await userHash(config.LOG_HASH_SALT, job.userId),
            clock(),
          );
          break;
      }
      message.ack();
    } catch (error) {
      logger.warn("job_failed", { type: job.type, attempts: message.attempts, error });
      message.retry({ delaySeconds: 30 });
    }
  }
}

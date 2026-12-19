/**
 * Daily email digest (SPEC.md FR-NOTIF-04, §4.8 `email.send`, §6.6, §6.11.5):
 * the morning cron queues opted-in members who have unread notifications and
 * haven't been active for 24 hours, within the email budget; the job sends one.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { EMAIL_LOGIN_RESERVE } from "../../shared/constants.ts";
import { DAY_MS, dayBucket } from "../../shared/dates.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import { notifications, users } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import type { Logger } from "../lib/logger.ts";
import { getCounter, incrementCounterStatement } from "./counters.ts";
import { createResendSender } from "./email/sender.ts";
import { digestEmail } from "./email/templates.ts";
import { unsubscribeToken } from "./email/unsubscribe.ts";
import { queueJobs, toNotificationDtos } from "./notifications.ts";

const DIGEST_ITEMS = 5;

/** Digests still allowed today: they stop when fewer than `EMAIL_LOGIN_RESERVE` sends remain (§6.6). */
async function digestAllowance(db: Db, config: AppConfig, now: number): Promise<number> {
  return (
    config.EMAIL_DAILY_BUDGET - EMAIL_LOGIN_RESERVE - (await getCounter(db, "emails_sent", now))
  );
}

/** Morning cron: queue one `email.send` per eligible member, within today's allowance. */
export async function queueDigests(
  db: Db,
  config: AppConfig,
  jobs: Queue<JobMessage>,
  now: number,
): Promise<number> {
  const allowance = await digestAllowance(db, config, now);
  if (allowance <= 0 || !config.RESEND_API_KEY) return 0;
  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.status, "active"),
        sql`json_extract(${users.notifyPrefs}, '$.digest') = 1`,
        sql`(${users.lastActiveAt} IS NULL OR ${users.lastActiveAt} < ${now - DAY_MS})`,
        sql`EXISTS (SELECT 1 FROM notifications WHERE user_id = ${users.id} AND read_at IS NULL)`,
      ),
    )
    .limit(allowance);
  await queueJobs(
    jobs,
    due.map(({ id }) => ({ type: "email.send", v: 1, template: "digest", userId: id }) as const),
  );
  return due.length;
}

/** `email.send` with template `digest`. Skips when one was already sent today. */
export async function sendDigest(
  db: Db,
  config: AppConfig,
  userId: string,
  logger: Logger,
  now: number,
): Promise<void> {
  const sentKey = `digest_sent:${userId}` as const;
  if (!config.RESEND_API_KEY || !config.UNSUBSCRIBE_SIGNING_KEY) return;
  if ((await getCounter(db, sentKey, now)) > 0) return;
  if ((await digestAllowance(db, config, now)) <= 0) return;
  const user = await db.select().from(users).where(eq(users.id, userId)).get();
  if (user?.status !== "active" || !user.notifyPrefs.digest) return;
  const unreadFilter = and(eq(notifications.userId, userId), isNull(notifications.readAt));
  const [rows, total] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(unreadFilter)
      .orderBy(desc(notifications.id))
      .limit(DIGEST_ITEMS),
    db.select({ n: sql<number>`count(*)` }).from(notifications).where(unreadFilter).get(),
  ]);
  if (rows.length === 0) return;
  const items = await toNotificationDtos(db, rows, now);
  const token = await unsubscribeToken(config.UNSUBSCRIBE_SIGNING_KEY, userId);
  const message = digestEmail({
    to: user.email,
    unread: total?.n ?? rows.length,
    items: items.map((item) => ({ title: item.title, body: item.body })),
    appUrl: `${config.APP_ORIGIN}/notifications`,
    settingsUrl: `${config.APP_ORIGIN}/settings/notifications`,
    unsubscribeUrl: `${config.APP_ORIGIN}/api/v1/email/unsubscribe?token=${encodeURIComponent(token)}`,
    mailingAddress: config.CONTACT_MAILING_ADDRESS,
  });
  await createResendSender({
    baseUrl: config.RESEND_BASE_URL,
    apiKey: config.RESEND_API_KEY,
    from: config.EMAIL_FROM,
  }).send(message);
  await runBatch(db, [
    incrementCounterStatement(db, "emails_sent", now),
    incrementCounterStatement(db, sentKey, now),
  ]);
  logger.info("digest_sent", { day: dayBucket(now) });
}

/** One-click unsubscribe (§4.7.17): the digest goes off at once (§6.11.5). */
export async function disableDigest(db: Db, userId: string, now: number): Promise<void> {
  await db
    .update(users)
    .set({
      notifyPrefs: sql`json_set(${users.notifyPrefs}, '$.digest', json('false'))`,
      updatedAt: now,
    })
    .where(eq(users.id, userId));
}

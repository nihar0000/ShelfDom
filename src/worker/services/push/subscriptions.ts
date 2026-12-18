/**
 * Push subscriptions and delivery (SPEC.md FR-NOTIF-02/03, §4.7.14, §4.8
 * `push.send`, §6.5 endpoint allowlist).
 */
import { and, eq, sql } from "drizzle-orm";
import { newId } from "../../../shared/ids.ts";
import {
  isAllowedPushEndpoint,
  type PushSubscribeInput,
} from "../../../shared/schemas/notifications.ts";
import type { Db } from "../../db/client.ts";
import { notifications, pushSubscriptions, users } from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { AppError } from "../../lib/app-error.ts";
import type { SubrequestBudget } from "../../lib/upstream.ts";
import { type NotificationType, PUSH_CATEGORY } from "../notifications.ts";
import { sendEmptyPush, type VapidKeys } from "./vapid.ts";

/** A subscription is deleted after this many consecutive failures (§4.8). */
export const PUSH_MAX_FAILURES = 5;

export function vapidKeys(config: AppConfig): VapidKeys | null {
  return config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY_JWK
    ? {
        publicKey: config.VAPID_PUBLIC_KEY,
        privateKeyJwk: config.VAPID_PRIVATE_KEY_JWK,
        subject: config.VAPID_SUBJECT,
      }
    : null;
}

/** `POST /push/subscriptions`: upsert by endpoint (a device moves to the signed-in member). */
export async function subscribe(
  db: Db,
  userId: string,
  input: PushSubscribeInput,
  userAgent: string | undefined,
  now: number,
): Promise<void> {
  if (!isAllowedPushEndpoint(input.endpoint)) throw new AppError("PUSH_ENDPOINT_INVALID");
  const values = {
    userId,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: userAgent ? userAgent.slice(0, 120) : null,
    failureCount: 0,
  };
  await db
    .insert(pushSubscriptions)
    .values({ id: newId("psh", now), endpoint: input.endpoint, createdAt: now, ...values })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
}

export async function unsubscribe(db: Db, userId: string, endpoint: string): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/**
 * `push.send` job: an empty push to each of the member's devices, if the
 * member allows push for this notification type. 404/410 removes a
 * subscription; other failures count up to `PUSH_MAX_FAILURES`.
 */
export async function runPushSend(
  db: Db,
  config: AppConfig,
  job: { userId: string; notificationId: string },
  now: number,
  budget: SubrequestBudget,
): Promise<{ sent: number; removed: number }> {
  const keys = vapidKeys(config);
  if (!keys) return { sent: 0, removed: 0 };
  const [found, subs] = await db.batch([
    db
      .select({ type: notifications.type, readAt: notifications.readAt, prefs: users.notifyPrefs })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .where(
        and(
          eq(notifications.id, job.notificationId),
          eq(notifications.userId, job.userId),
          eq(users.status, "active"),
        ),
      ),
    db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, job.userId)),
  ]);
  const row = found[0];
  if (!row || row.readAt !== null) return { sent: 0, removed: 0 };
  const category = PUSH_CATEGORY[row.type as NotificationType] ?? null;
  if (category === null || !row.prefs.push[category]) return { sent: 0, removed: 0 };

  let sent = 0;
  let removed = 0;
  for (const sub of subs) {
    if (budget.remaining <= 0) break;
    budget.spend();
    const status = await sendEmptyPush(sub.endpoint, keys, now);
    if (status >= 200 && status < 300) {
      sent += 1;
      await db
        .update(pushSubscriptions)
        .set({ failureCount: 0, lastSuccessAt: now })
        .where(eq(pushSubscriptions.id, sub.id));
    } else if (status === 404 || status === 410 || sub.failureCount + 1 >= PUSH_MAX_FAILURES) {
      removed += 1;
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
    } else {
      await db
        .update(pushSubscriptions)
        .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
        .where(eq(pushSubscriptions.id, sub.id));
    }
  }
  return { sent, removed };
}

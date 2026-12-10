/**
 * Activity tracking for retention metrics (SPEC.md §4.4, §7.6): one
 * `user_activity_days` row and a `last_active_at` update per member per UTC day,
 * written only on the first request of the day.
 */
import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { dayBucket } from "../../shared/dates.ts";
import { runBatch } from "../db/batch.ts";
import { userActivityDays, users } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";

export function activity(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get("auth");
    const now = c.get("clock")();
    if (auth && auth.user.status === "active") {
      const { user } = auth;
      const today = dayBucket(now);
      if (user.lastActiveAt === null || dayBucket(user.lastActiveAt) !== today) {
        const db = c.get("db");
        await runBatch(db, [
          db.insert(userActivityDays).values({ userId: user.id, day: today }).onConflictDoNothing(),
          db.update(users).set({ lastActiveAt: now }).where(eq(users.id, user.id)),
        ]);
        c.set("auth", { ...auth, user: { ...user, lastActiveAt: now } });
      }
    }
    await next();
  };
}

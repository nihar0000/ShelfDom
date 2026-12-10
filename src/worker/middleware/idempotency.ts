/**
 * Idempotency keys (SPEC.md §4.6) for routes marked "Idem". Mount after
 * `requireRole`, so a member is always present.
 * - `Idempotency-Key` (UUID v4) is required (`400 VALIDATION_FAILED`).
 * - The first non-5xx response is stored for 24 h per member and key; a repeat
 *   returns it with `Idempotent-Replay: true`.
 * - The same key on a different route returns `422 IDEMPOTENCY_KEY_REUSED`.
 */
import { and, eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import { DAY_MS } from "../../shared/dates.ts";
import { idempotencyKeys } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_STORED_BODY = 64 * 1024;

export function idempotency(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get("auth");
    if (!auth) throw new AppError("UNAUTHENTICATED");
    const key = c.req.header("Idempotency-Key")?.toLowerCase();
    if (!key || !UUID_V4.test(key)) {
      throw new AppError("VALIDATION_FAILED", undefined, [
        { path: "Idempotency-Key", message: "Send a UUID v4 Idempotency-Key header." },
      ]);
    }
    const db = c.get("db");
    const now = c.get("clock")();
    const route = `${c.req.method} ${routePath(c)}`;
    const where = and(eq(idempotencyKeys.userId, auth.user.id), eq(idempotencyKeys.key, key));
    const stored = await db.select().from(idempotencyKeys).where(where).get();
    if (stored && stored.createdAt > now - DAY_MS) {
      if (stored.route !== route) throw new AppError("IDEMPOTENCY_KEY_REUSED");
      return new Response(stored.responseBody || null, {
        status: stored.responseStatus,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "private, no-store",
          "Idempotent-Replay": "true",
        },
      });
    }
    if (stored) await db.delete(idempotencyKeys).where(where);

    await next();

    if (c.res.status >= 500) return;
    const body = await c.res.clone().text();
    if (body.length > MAX_STORED_BODY) return;
    await db
      .insert(idempotencyKeys)
      .values({
        userId: auth.user.id,
        key,
        route,
        responseStatus: c.res.status,
        responseBody: body,
        createdAt: now,
      })
      .onConflictDoNothing();
  };
}

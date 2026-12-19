/**
 * Rate limits through the Workers Rate Limiting binding (SPEC.md §6.6).
 * The key is the member ID when signed in (unless `ip` is asked for), else the
 * client IP. A `429 RATE_LIMITED` carries `Retry-After` (set by the error handler).
 */
import type { Context, MiddlewareHandler } from "hono";
import { RATE_LIMIT_PERIOD_SECONDS } from "../../shared/constants.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";

type LimiterName = "RL_AUTH" | "RL_READ" | "RL_WRITE" | "RL_MESSAGE" | "RL_SCAN";

export function clientIp(c: Context<AppEnv>): string {
  return c.req.header("CF-Connecting-IP") ?? "unknown";
}

export async function enforceLimit(
  c: Context<AppEnv>,
  limiter: LimiterName,
  keyBy: "ip" | "member-or-ip",
): Promise<void> {
  const userId = keyBy === "member-or-ip" ? c.get("auth")?.user.id : undefined;
  const key = userId ? `u:${userId}` : `ip:${clientIp(c)}`;
  const { success } = await c.env[limiter].limit({ key });
  if (!success) {
    throw new AppError("RATE_LIMITED", undefined, { retryAfter: RATE_LIMIT_PERIOD_SECONDS });
  }
}

export function rateLimit(
  limiter: LimiterName,
  keyBy: "ip" | "member-or-ip",
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await enforceLimit(c, limiter, keyBy);
    await next();
  };
}

/** `RL_READ` for every GET and `RL_WRITE` for every state-changing request under `/api/v1`. */
export function apiRateLimits(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const method = c.req.method;
    if (method === "GET" || method === "HEAD") await enforceLimit(c, "RL_READ", "member-or-ip");
    else if (method !== "OPTIONS") await enforceLimit(c, "RL_WRITE", "member-or-ip");
    await next();
  };
}

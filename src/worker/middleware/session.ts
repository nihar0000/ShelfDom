/**
 * Session middleware (SPEC.md §6.2): creates the request's Drizzle client,
 * resolves the session cookie to `c.var.auth`, re-sends the cookie after a
 * sliding refresh, and sets the pseudonymous `userHash` for the request log
 * (§7.5). An invalid or expired cookie is cleared.
 */
import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { createDb } from "../db/client.ts";
import type { AppEnv } from "../env.ts";
import { sha256Hex } from "../lib/crypto.ts";
import {
  clearSessionCookie,
  readSessionToken,
  sessionCookieName,
  setSessionCookie,
  validateSession,
} from "../services/auth/sessions.ts";

/** `sha256(LOG_HASH_SALT + userId)`, first 16 hex characters (§7.5). */
export async function userHash(salt: string | null, userId: string): Promise<string> {
  return (await sha256Hex(`${salt ?? ""}${userId}`)).slice(0, 16);
}

export function session(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const db = createDb(c.env.DB);
    c.set("db", db);
    c.set("auth", null);
    const token = readSessionToken(c);
    if (token) {
      const result = await validateSession(db, token, c.get("clock")());
      if (result) {
        c.set("auth", { sessionId: result.session.id, user: result.user });
        c.set("userHash", await userHash(c.get("config").LOG_HASH_SALT, result.user.id));
        if (result.refreshed) setSessionCookie(c, token);
      } else {
        clearSessionCookie(c);
      }
    } else if (getCookie(c, sessionCookieName(c.get("config"))) !== undefined) {
      clearSessionCookie(c);
    }
    await next();
  };
}

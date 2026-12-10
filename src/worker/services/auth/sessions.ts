/**
 * Sessions (SPEC.md §6.2, FR-AUTH-07; Copenhagen Book patterns).
 * - Token: 20 random bytes, lowercase base32. Only its SHA-256 (hex) is stored,
 *   as `sessions.id`.
 * - 30-day lifetime, pushed to now + 30 days when fewer than 15 remain.
 * - `last_seen_at` updates at most once per hour.
 * - A brand-new token at every sign-in (no session fixation).
 */
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { SESSION_REFRESH_THRESHOLD_DAYS, SESSION_TTL_DAYS } from "../../../shared/constants.ts";
import { DAY_MS, HOUR_MS } from "../../../shared/dates.ts";
import type { Db } from "../../db/client.ts";
import { type SessionRow, sessions, type UserRow, users } from "../../db/schema.ts";
import type { AppConfig, AppEnv } from "../../env.ts";
import { generateToken, sha256Hex } from "../../lib/crypto.ts";
import { isLocalHttpOrigin } from "../../middleware/security-headers.ts";

export const SESSION_TTL_MS = SESSION_TTL_DAYS * DAY_MS;
const REFRESH_THRESHOLD_MS = SESSION_REFRESH_THRESHOLD_DAYS * DAY_MS;
const LAST_SEEN_INTERVAL_MS = HOUR_MS;
const USER_AGENT_MAX = 120;
const TOKEN_PATTERN = /^[a-z2-7]{32}$/;

/** Cookie names: `__Host-` everywhere except plain-HTTP localhost (§6.2). */
export function sessionCookieName(config: AppConfig): string {
  return isLocalHttpOrigin(config.APP_ORIGIN) ? "sd_session" : "__Host-sd_session";
}

export function oauthCookieName(config: AppConfig): string {
  return isLocalHttpOrigin(config.APP_ORIGIN) ? "sd_oauth" : "__Host-sd_oauth";
}

/** Secure is omitted only on http://localhost (§6.2). */
export function cookieIsSecure(config: AppConfig): boolean {
  return !isLocalHttpOrigin(config.APP_ORIGIN);
}

export function setSessionCookie(c: Context<AppEnv>, token: string): void {
  const config = c.get("config");
  setCookie(c, sessionCookieName(config), token, {
    path: "/",
    secure: cookieIsSecure(config),
    httpOnly: true,
    sameSite: "Lax",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  const config = c.get("config");
  deleteCookie(c, sessionCookieName(config), {
    path: "/",
    secure: cookieIsSecure(config),
    httpOnly: true,
    sameSite: "Lax",
  });
}

export function readSessionToken(c: Context<AppEnv>): string | null {
  const token = getCookie(c, sessionCookieName(c.get("config")));
  return token && TOKEN_PATTERN.test(token) ? token : null;
}

/** Create a session for `userId` and return the token for the cookie. */
export async function createSession(
  db: Db,
  userId: string,
  userAgent: string | null,
  now: number,
): Promise<string> {
  const token = generateToken();
  await db.insert(sessions).values({
    id: await sha256Hex(token),
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    lastSeenAt: now,
    userAgent: userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null,
  });
  return token;
}

export interface ValidatedSession {
  session: SessionRow;
  user: UserRow;
  /** True when the expiry was pushed out, so the cookie must be re-sent. */
  refreshed: boolean;
}

/**
 * Look up a session token. Expired sessions and deleted accounts are removed or
 * ignored; a session near its end is extended (sliding expiry).
 */
export async function validateSession(
  db: Db,
  token: string,
  now: number,
): Promise<ValidatedSession | null> {
  const id = await sha256Hex(token);
  const row = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .get();
  if (!row) return null;
  if (row.session.expiresAt <= now) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  if (row.user.status === "deleted") return null;

  const refreshed = row.session.expiresAt - now < REFRESH_THRESHOLD_MS;
  const touch = now - row.session.lastSeenAt >= LAST_SEEN_INTERVAL_MS;
  if (refreshed || touch) {
    const expiresAt = refreshed ? now + SESSION_TTL_MS : row.session.expiresAt;
    await db.update(sessions).set({ expiresAt, lastSeenAt: now }).where(eq(sessions.id, id));
    return { session: { ...row.session, expiresAt, lastSeenAt: now }, user: row.user, refreshed };
  }
  return { session: row.session, user: row.user, refreshed: false };
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/** Sign out everywhere (FR-AUTH-07): every session of the member. */
export async function deleteAllSessions(db: Db, userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

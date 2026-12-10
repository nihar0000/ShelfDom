/**
 * Authentication and sessions (SPEC.md §4.7.3, §6.2, §6.5, §6.6, FR-AUTH-01 to 10).
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, dayBucket, MINUTE_MS } from "../../src/shared/dates.ts";
import {
  dailyCounters,
  emailTokens,
  oauthAccounts,
  sessions,
  users,
} from "../../src/worker/db/schema.ts";
import { sha256Hex } from "../../src/worker/lib/crypto.ts";
import { decodeOAuthState } from "../../src/worker/services/auth/google.ts";
import {
  cookiesFrom,
  db,
  type FakeUpstreams,
  fakeUpstreams,
  ORIGIN,
  seedUser,
  sessionFor,
  setCookieHeader,
  T0,
  type TestClock,
  testApp,
  testClock,
  tokenFromEmail,
  uniqueEmail,
  uniqueIp,
} from "./helpers.ts";

let clock: TestClock;
let upstreams: FakeUpstreams;
let call: ReturnType<typeof testApp>;

beforeEach(() => {
  clock = testClock();
  upstreams = fakeUpstreams(clock);
  call = testApp(clock);
});
afterEach(() => upstreams.restore());

const requestLink = (email: string, extra: Record<string, unknown> = {}, ip = uniqueIp()) =>
  call("/api/v1/auth/magic-link", {
    method: "POST",
    body: { email, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", ...extra },
    ip,
  });

const verify = (token: string) =>
  call("/api/v1/auth/magic-link/verify", { method: "POST", body: { token } });

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe("POST /auth/magic-link", () => {
  it("FR-AUTH-04 returns the same 202 for known and unknown emails", async () => {
    const known = await seedUser("member");
    const a = await requestLink(known.email);
    const b = await requestLink(uniqueEmail("nobody"));
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    expect(await a.json()).toEqual({ sent: true });
    expect(await b.json()).toEqual({ sent: true });
  });

  it("FR-AUTH-03 emails a link carrying the token in the URL fragment, stored only as a hash", async () => {
    const email = uniqueEmail();
    await requestLink(email, { next: "/wanted" });
    const sent = upstreams.emails.at(-1);
    expect(sent?.to).toBe(email);
    expect(sent?.html).toMatch(
      new RegExp(`${ORIGIN}/auth/verify#token=[A-Za-z0-9_-]{43}&amp;next=%2Fwanted`),
    );
    const token = tokenFromEmail(upstreams, email);
    const rows = await db.select().from(emailTokens).where(eq(emailTokens.email, email)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(await sha256Hex(token));
    expect(rows[0]?.expiresAt).toBe(T0 + 15 * MINUTE_MS);
  });

  it("FR-AUTH-05 a failed Turnstile check returns 400 TURNSTILE_FAILED and sends nothing", async () => {
    upstreams.turnstile = "fail";
    const res = await requestLink(uniqueEmail());
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("TURNSTILE_FAILED");
    expect(upstreams.emails).toHaveLength(0);
  });

  it("FR-AUTH-05 the 4th request for one email within 15 minutes returns 429 with Retry-After", async () => {
    const email = uniqueEmail();
    for (let i = 0; i < 3; i += 1) {
      expect((await requestLink(email)).status).toBe(202);
      clock.advance(MINUTE_MS);
    }
    const res = await requestLink(email);
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe("RATE_LIMITED");
    expect(Number(res.headers.get("Retry-After"))).toBe(12 * 60);
    clock.advance(12 * MINUTE_MS);
    expect((await requestLink(email)).status).toBe(202);
  });

  it("§6.6 the 6th sign-in-link request within a minute from one IP returns 429 with Retry-After", async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 5; i += 1)
      expect((await requestLink(uniqueEmail(), {}, ip)).status).toBe(202);
    const res = await requestLink(uniqueEmail(), {}, ip);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });

  it("§6.6 returns 503 EMAIL_UNAVAILABLE once 95 emails were sent today", async () => {
    await db
      .insert(dailyCounters)
      .values({ day: dayBucket(T0), key: "emails_sent", count: 95 })
      .onConflictDoUpdate({ target: [dailyCounters.day, dailyCounters.key], set: { count: 95 } });
    const res = await requestLink(uniqueEmail());
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("EMAIL_UNAVAILABLE");
    await db.delete(dailyCounters).where(eq(dailyCounters.day, dayBucket(T0)));
  });

  it("§4.9 a Resend failure returns 503 and does not count toward the per-email limit", async () => {
    const email = uniqueEmail();
    upstreams.resendStatus = 500;
    expect((await requestLink(email)).status).toBe(503);
    expect(
      await db.select().from(emailTokens).where(eq(emailTokens.email, email)).all(),
    ).toHaveLength(0);
  });

  it("§6.5 rejects open-redirect `next` values and unknown keys with 400", async () => {
    for (const next of ["//evil.example", "/\\evil.example", "https://evil.example"]) {
      const res = await requestLink(uniqueEmail(), { next });
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("VALIDATION_FAILED");
    }
    const res = await requestLink(uniqueEmail(), { admin: true });
    expect(res.status).toBe(400);
  });
});

describe("POST /auth/magic-link/verify", () => {
  it("FR-AUTH-03 signs in once; a second use returns TOKEN_INVALID", async () => {
    const email = uniqueEmail();
    await requestLink(email);
    const token = tokenFromEmail(upstreams, email);
    const first = await verify(token);
    expect(first.status).toBe(200);
    const body = (await first.json()) as { user: { email: string; status: string }; next: string };
    expect(body.user).toMatchObject({ email, status: "pending_onboarding" });
    expect(body.next).toBe("/onboarding");
    expect(cookiesFrom(first).sd_session).toMatch(/^[a-z2-7]{32}$/);

    const second = await verify(token);
    expect(second.status).toBe(400);
    expect(await errorCode(second)).toBe("TOKEN_INVALID");
  });

  it("FR-AUTH-03 a token expires after 15 minutes", async () => {
    const email = uniqueEmail();
    await requestLink(email);
    const token = tokenFromEmail(upstreams, email);
    clock.advance(15 * MINUTE_MS);
    const res = await verify(token);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("TOKEN_INVALID");
  });

  it("FR-AUTH-03 signing in voids the email's other outstanding links", async () => {
    const email = uniqueEmail();
    await requestLink(email);
    const older = tokenFromEmail(upstreams, email);
    await requestLink(email);
    const newer = tokenFromEmail(upstreams, email);
    expect((await verify(newer)).status).toBe(200);
    expect(await errorCode(await verify(older))).toBe("TOKEN_INVALID");
  });

  it("FR-AUTH-03 unknown and malformed tokens fail the same way", async () => {
    expect(await errorCode(await verify("A".repeat(43)))).toBe("TOKEN_INVALID");
    expect((await verify("short")).status).toBe(400);
  });

  it("FR-AUTH-08 an existing member signs in to the same account and goes home", async () => {
    const member = await seedUser("member");
    await requestLink(member.email);
    const res = await verify(tokenFromEmail(upstreams, member.email));
    const body = (await res.json()) as { user: { id: string }; next: string };
    expect(body.user.id).toBe(member.id);
    expect(body.next).toBe("/home");
  });

  it("FR-AUTH-09 an ADMIN_EMAILS address gets role admin at sign-in", async () => {
    await db.delete(users).where(eq(users.email, "founder@example.com"));
    await requestLink("founder@example.com");
    const res = await verify(tokenFromEmail(upstreams, "founder@example.com"));
    expect(((await res.json()) as { user: { role: string } }).user.role).toBe("admin");
  });
});

describe("§6.2 session cookie", () => {
  it("§6.2 local cookie: sd_session, HttpOnly, SameSite=Lax, Path=/, Max-Age=2592000, no Secure", async () => {
    const email = uniqueEmail();
    await requestLink(email);
    const res = await verify(tokenFromEmail(upstreams, email));
    const header = setCookieHeader(res, "sd_session") ?? "";
    expect(header).toMatch(
      /^sd_session=[a-z2-7]{32}; Max-Age=2592000; Path=\/; HttpOnly; SameSite=Lax$/,
    );
    expect(header).not.toMatch(/Secure/);
  });

  it("§6.2 deployed cookie: __Host-sd_session with Secure", async () => {
    const httpsCall = testApp(clock, {
      APP_ORIGIN: "https://shelfdom.test",
      APP_DOMAIN: "shelfdom.test",
    });
    const email = uniqueEmail();
    await httpsCall("/api/v1/auth/magic-link", {
      method: "POST",
      body: { email, turnstileToken: "token" },
    });
    const res = await httpsCall("/api/v1/auth/magic-link/verify", {
      method: "POST",
      body: { token: tokenFromEmail(upstreams, email) },
    });
    expect(setCookieHeader(res, "__Host-sd_session")).toMatch(
      /^__Host-sd_session=[a-z2-7]{32}; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
  });

  it("§6.2 only the SHA-256 of the token is stored as sessions.id", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member);
    const token = cookie.split("=")[1] ?? "";
    const row = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, await sha256Hex(token)))
      .get();
    expect(row?.userId).toBe(member.id);
  });

  it("§6.2 sliding refresh: re-sent only when fewer than 15 days remain", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member, T0);
    clock.advance(10 * DAY_MS);
    const early = await call("/api/v1/auth/session", { cookie });
    expect(setCookieHeader(early, "sd_session")).toBeUndefined();

    clock.advance(6 * DAY_MS); // 16 days in: 14 remain
    const late = await call("/api/v1/auth/session", { cookie });
    expect(setCookieHeader(late, "sd_session")).toMatch(/Max-Age=2592000/);
    const token = cookie.split("=")[1] ?? "";
    const row = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, await sha256Hex(token)))
      .get();
    expect(row?.expiresAt).toBe(clock.now + 30 * DAY_MS);
    expect(row?.lastSeenAt).toBe(clock.now);
  });

  it("§6.2 an expired session signs out and clears the cookie", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member, T0);
    clock.advance(30 * DAY_MS);
    const res = await call("/api/v1/auth/session", { cookie });
    expect(await res.json()).toEqual({ user: null });
    expect(setCookieHeader(res, "sd_session")).toMatch(/Max-Age=0/);
  });

  it("FR-AUTH-07 logout deletes the session; logout-all deletes every session", async () => {
    const member = await seedUser("member");
    const a = await sessionFor(member);
    const b = await sessionFor(member);
    const out = await call("/api/v1/auth/logout", { method: "POST", cookie: a });
    expect(out.status).toBe(204);
    expect(setCookieHeader(out, "sd_session")).toMatch(/Max-Age=0/);
    expect(await (await call("/api/v1/auth/session", { cookie: a })).json()).toEqual({
      user: null,
    });
    expect(
      ((await (await call("/api/v1/auth/session", { cookie: b })).json()) as { user: unknown })
        .user,
    ).not.toBeNull();

    await sessionFor(member);
    expect((await call("/api/v1/auth/logout-all", { method: "POST", cookie: b })).status).toBe(204);
    expect(
      await db.select().from(sessions).where(eq(sessions.userId, member.id)).all(),
    ).toHaveLength(0);
  });
});

describe("Google sign-in (§4.9, FR-AUTH-01, FR-AUTH-02)", () => {
  async function start(next?: string) {
    const res = await call(
      `/api/v1/auth/google/start${next ? `?next=${encodeURIComponent(next)}` : ""}`,
    );
    const cookie = cookiesFrom(res).sd_oauth ?? "";
    return { res, cookie, location: new URL(res.headers.get("Location") ?? "") };
  }

  function callback(cookie: string, state: string, code = "auth-code") {
    return call(`/api/v1/auth/google/callback?code=${code}&state=${encodeURIComponent(state)}`, {
      cookie: `sd_oauth=${cookie}`,
    });
  }

  it("FR-AUTH-01 start redirects to Google with PKCE S256 and state, setting a 10-minute cookie", async () => {
    const { res, cookie, location } = await start("/wanted");
    expect(res.status).toBe(302);
    expect(location.origin + location.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("scope")).toBe("openid email profile");
    expect(location.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/v1/auth/google/callback`);
    const saved = decodeOAuthState(cookie);
    expect(saved?.state).toBe(location.searchParams.get("state"));
    expect(saved?.next).toBe("/wanted");
    expect(setCookieHeader(res, "sd_oauth")).toMatch(
      /Max-Age=600; Path=\/; HttpOnly; SameSite=Lax/,
    );
  });

  it("FR-AUTH-01 a new verified Google user lands on /onboarding with a session", async () => {
    const email = uniqueEmail("google");
    upstreams.google = { sub: `sub-${email}`, email, email_verified: true };
    const { cookie, location } = await start();
    const res = await callback(cookie, location.searchParams.get("state") ?? "");
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/onboarding");
    expect(cookiesFrom(res).sd_session).toMatch(/^[a-z2-7]{32}$/);
    expect(setCookieHeader(res, "sd_oauth")).toMatch(/Max-Age=0/);
    const sent = upstreams.googleTokenRequests.at(-1);
    expect(sent?.get("code_verifier")).toBe(decodeOAuthState(cookie)?.codeVerifier);
  });

  it("FR-AUTH-02 an unverified Google email is refused", async () => {
    upstreams.google = { email: uniqueEmail("google"), email_verified: false };
    const { cookie, location } = await start();
    const res = await callback(cookie, location.searchParams.get("state") ?? "");
    expect(res.headers.get("Location")).toBe("/auth/error?reason=email_unverified");
    expect(cookiesFrom(res).sd_session).toBeUndefined();
  });

  it("§6.2 a state mismatch, missing cookie or token failure redirects to oauth_failed", async () => {
    const { cookie } = await start();
    expect((await callback(cookie, "x".repeat(43))).headers.get("Location")).toBe(
      "/auth/error?reason=oauth_failed",
    );
    const noCookie = await call("/api/v1/auth/google/callback?code=c&state=s");
    expect(noCookie.headers.get("Location")).toBe("/auth/error?reason=oauth_failed");
    upstreams.google = null;
    const fresh = await start();
    const failed = await callback(fresh.cookie, fresh.location.searchParams.get("state") ?? "");
    expect(failed.headers.get("Location")).toBe("/auth/error?reason=oauth_failed");
  });

  it("§4.9 an ID token for another audience is refused", async () => {
    upstreams.google = { email: uniqueEmail("google"), aud: "someone-else" };
    const { cookie, location } = await start();
    const res = await callback(cookie, location.searchParams.get("state") ?? "");
    expect(res.headers.get("Location")).toBe("/auth/error?reason=oauth_failed");
  });

  it("FR-AUTH-08 Google and email sign-in reach the same account; `next` is honoured for members", async () => {
    const member = await seedUser("member");
    upstreams.google = {
      sub: `sub-${member.id}`,
      email: member.email.toUpperCase(),
      picture: "https://lh3.googleusercontent.com/a/x",
    };
    const { cookie, location } = await start("/wanted");
    const res = await callback(cookie, location.searchParams.get("state") ?? "");
    expect(res.headers.get("Location")).toBe("/wanted");
    const link = await db
      .select()
      .from(oauthAccounts)
      .where(eq(oauthAccounts.userId, member.id))
      .get();
    expect(link?.providerUserId).toBe(`sub-${member.id}`);
    const updated = await db.select().from(users).where(eq(users.id, member.id)).get();
    expect(updated?.googlePhotoUrl).toBe("https://lh3.googleusercontent.com/a/x");
  });

  it("§6.5 an unsafe `next` is dropped at start", async () => {
    const { cookie } = await start("//evil.example");
    expect(decodeOAuthState(cookie)?.next).toBeNull();
  });
});

describe("§6.5 CSRF and body type", () => {
  it("§6.5 a state-changing request without a matching Origin returns 403 CSRF_REJECTED", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member);
    for (const origin of [null, "https://evil.example"]) {
      const res = await call("/api/v1/auth/logout", { method: "POST", cookie, origin });
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe("CSRF_REJECTED");
    }
    const patch = await call("/api/v1/me", {
      method: "PATCH",
      cookie,
      origin: null,
      body: { bio: "x" },
    });
    expect(await errorCode(patch)).toBe("CSRF_REJECTED");
  });

  it("§4.6 a non-JSON body returns 415", async () => {
    const res = await call("/api/v1/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "email=a@example.com",
    });
    expect(res.status).toBe(415);
  });

  it("§4.6 per-user responses are private, no-store", async () => {
    const res = await call("/api/v1/auth/session");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

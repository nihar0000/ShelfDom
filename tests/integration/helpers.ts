/**
 * Integration-test helpers (SPEC.md §8.1): the real Hono app inside workerd with
 * Miniflare D1 and rate limiters, a controllable clock, and a `fetch` stub that
 * plays Turnstile, Resend and Google.
 */
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import { createApp } from "../../src/worker/app.ts";
import { createDb } from "../../src/worker/db/client.ts";
import { type UserRow, users } from "../../src/worker/db/schema.ts";
import type { Bindings } from "../../src/worker/env.ts";
import { encodeBase64Url } from "../../src/worker/lib/crypto.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { createSession } from "../../src/worker/services/auth/sessions.ts";

export const ORIGIN = "http://localhost:5173";
export const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
export const db = createDb(env.DB);

export interface TestClock {
  now: number;
  advance(ms: number): void;
}

export function testClock(start = T0): TestClock {
  const clock: TestClock = {
    now: start,
    advance(ms) {
      clock.now += ms;
    },
  };
  return clock;
}

let ipCounter = 0;
/** A fresh client IP, so per-IP rate limits never leak between tests. */
export function uniqueIp(): string {
  ipCounter += 1;
  return `10.${Math.floor(ipCounter / 65536) % 256}.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}

let emailCounter = 0;
export function uniqueEmail(prefix = "reader"): string {
  emailCounter += 1;
  return `${prefix}${emailCounter}.${Date.now().toString(36)}@example.com`;
}

export interface CallOptions {
  method?: string;
  body?: unknown;
  /** Sent as-is (for example image bytes); set Content-Type in `headers`. */
  rawBody?: Uint8Array;
  cookie?: string;
  ip?: string;
  /** `null` sends no Origin header. Defaults to the app origin for unsafe methods. */
  origin?: string | null;
  headers?: Record<string, string>;
}

const silentLogger = createLogger({}, { sink: () => {} });

/** An app bound to `clock`; `envOverrides` replace bindings (for example `APP_ORIGIN`). */
export function testApp(
  clock: TestClock,
  envOverrides: Partial<Bindings> = {},
  logger = silentLogger,
) {
  const app = createApp({ clock: () => clock.now, logger });
  const bindings = { ...env, ...envOverrides };
  const origin = envOverrides.APP_ORIGIN ?? ORIGIN;
  return async function call(path: string, options: CallOptions = {}): Promise<Response> {
    const method = options.method ?? "GET";
    const headers = new Headers(options.headers);
    headers.set("CF-Connecting-IP", options.ip ?? uniqueIp());
    if (options.cookie) headers.set("Cookie", options.cookie);
    const sendOrigin =
      options.origin === undefined ? (method === "GET" ? null : origin) : options.origin;
    if (sendOrigin) headers.set("Origin", sendOrigin);
    let body: string | Uint8Array | undefined = options.rawBody;
    if (options.body !== undefined) {
      body = JSON.stringify(options.body);
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    }
    const ctx = createExecutionContext();
    const res = await app.fetch(
      new Request(`${origin}${path}`, {
        method,
        headers,
        redirect: "manual",
        ...(body === undefined ? {} : { body }),
      }),
      bindings,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    return res;
  };
}

/** `name=value` pairs from every Set-Cookie header, ready for a Cookie header. */
export function cookiesFrom(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const header of res.headers.getSetCookie()) {
    const [pair] = header.split(";");
    const index = pair?.indexOf("=") ?? -1;
    if (pair && index > 0) out[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return out;
}

export function setCookieHeader(res: Response, name: string): string | undefined {
  return res.headers.getSetCookie().find((header) => header.startsWith(`${name}=`));
}

// Fake upstreams

export interface SentEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface GoogleClaims {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  aud?: string;
  iss?: string;
  exp?: number;
  picture?: string;
}

export interface FakeUpstreams {
  emails: SentEmail[];
  /** Turnstile verdict for the next calls. */
  turnstile: "pass" | "fail";
  /** Resend status for the next calls. */
  resendStatus: number;
  /** Claims Google's token endpoint will return; `null` makes it fail. */
  google: GoogleClaims | null;
  /** Bodies posted to Google's token endpoint. */
  googleTokenRequests: URLSearchParams[];
  restore(): void;
}

export const GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";

function fakeIdToken(claims: GoogleClaims, now: number): string {
  const encode = (value: unknown) =>
    encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const payload = {
    iss: "https://accounts.google.com",
    aud: GOOGLE_CLIENT_ID,
    sub: "google-sub-1",
    email: "reader@example.com",
    email_verified: true,
    exp: Math.floor(now / 1000) + 3600,
    ...claims,
  };
  return `${encode({ alg: "RS256", typ: "JWT" })}.${encode(payload)}.signature`;
}

/** Stubs global `fetch` for Turnstile, Resend and Google; anything else fails the test. */
export function fakeUpstreams(clock: TestClock): FakeUpstreams {
  const state: FakeUpstreams = {
    emails: [],
    turnstile: "pass",
    resendStatus: 200,
    google: {},
    googleTokenRequests: [],
    restore: () => spy.mockRestore(),
  };
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      return Response.json(
        state.turnstile === "pass"
          ? { success: true, "error-codes": [], metadata: { result_with_testing_key: true } }
          : { success: false, "error-codes": ["invalid-input-response"] },
      );
    }
    if (url === "https://api.resend.com/emails") {
      if (state.resendStatus !== 200) return new Response("error", { status: state.resendStatus });
      state.emails.push(JSON.parse(String(init?.body)) as SentEmail);
      return Response.json({ id: crypto.randomUUID() });
    }
    if (url === "https://oauth2.googleapis.com/token") {
      state.googleTokenRequests.push(new URLSearchParams(String(init?.body)));
      if (!state.google) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json({
        id_token: fakeIdToken(state.google, clock.now),
        token_type: "Bearer",
      });
    }
    throw new Error(`Unexpected outbound fetch in test: ${url}`);
  });
  return state;
}

/** The sign-in token from the latest email to `to` (read from the URL fragment). */
export function tokenFromEmail(upstreams: FakeUpstreams, to: string): string {
  const email = upstreams.emails.findLast((message) => message.to === to);
  const match = email?.text.match(/\/auth\/verify#([^\s]+)/);
  const token = match?.[1] ? new URLSearchParams(match[1]).get("token") : null;
  if (!token) throw new Error(`No sign-in link emailed to ${to}`);
  return token;
}

// Seeded accounts

export type Persona = "pending" | "member" | "suspended" | "admin";

let handleCounter = 0;

export async function seedUser(
  persona: Persona,
  overrides: Partial<UserRow> = {},
): Promise<UserRow> {
  handleCounter += 1;
  const onboarded = persona !== "pending";
  const row = await db
    .insert(users)
    .values({
      id: newId("usr", T0),
      email: uniqueEmail(persona),
      emailVerifiedAt: T0,
      status:
        persona === "pending"
          ? "pending_onboarding"
          : persona === "suspended"
            ? "suspended"
            : "active",
      role: persona === "admin" ? "admin" : "member",
      displayName: onboarded ? `Reader ${handleCounter}` : null,
      handle: onboarded ? `reader_${handleCounter}_${Date.now().toString(36).slice(-4)}` : null,
      fsa: onboarded ? "M5V" : null,
      crestSeed: 12345,
      createdAt: T0,
      updatedAt: T0,
      ...overrides,
    })
    .returning()
    .get();
  if (!row) throw new Error("seedUser failed");
  return row;
}

/** A session cookie for `user` (local cookie name). */
export async function sessionFor(user: UserRow, now = T0): Promise<string> {
  const token = await createSession(db, user.id, "vitest", now);
  return `sd_session=${token}`;
}

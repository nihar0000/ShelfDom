/**
 * Test doubles for Worker bindings used by Node unit tests of the Hono app.
 * Integration tests in workerd use real Miniflare bindings instead.
 */
import type { Bindings } from "../../src/worker/env.ts";

export interface FakeDbOptions {
  /** What `SELECT 1` returns; `"throw"` simulates a database outage. */
  selectOne?: { ok: number } | null | "throw";
}

export function fakeDb(options: FakeDbOptions = {}): D1Database {
  const selectOne = options.selectOne === undefined ? { ok: 1 } : options.selectOne;
  return {
    prepare: () => ({
      first: async () => {
        if (selectOne === "throw") throw new Error("D1 unavailable");
        return selectOne;
      },
    }),
  } as unknown as D1Database;
}

/** A queue producer that drops messages (Node unit tests only). */
export const discardingQueue = {
  send: async () => {},
  sendBatch: async () => {},
} as unknown as Queue<never>;

/** A rate limiter that always allows (Node unit tests only). */
export const allowAllLimiter: RateLimit = { limit: async () => ({ success: true }) };

/** Valid local-development bindings, matching wrangler.jsonc "vars". */
export function testBindings(overrides: Partial<Record<keyof Bindings, unknown>> = {}): Bindings {
  return {
    DB: fakeDb(),
    ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher,
    RL_AUTH: allowAllLimiter,
    RL_READ: allowAllLimiter,
    RL_WRITE: allowAllLimiter,
    RL_SCAN: allowAllLimiter,
    JOBS: discardingQueue,
    APP_ENV: "development",
    APP_ORIGIN: "http://localhost:5173",
    APP_DOMAIN: "localhost:5173",
    LEGAL_TERMS_VERSION: "2026-12-01",
    LEGAL_PRIVACY_VERSION: "2026-12-01",
    GEMINI_MODEL: "gemini-3.5-flash-lite",
    GEMINI_BASE_URL: "https://generativelanguage.googleapis.com",
    GEMINI_DAILY_REQUEST_BUDGET: "200",
    SCAN_DAILY_LIMIT_PER_USER: "5",
    OPEN_LIBRARY_BASE_URL: "https://openlibrary.org",
    OPEN_LIBRARY_CONTACT_EMAIL: "hello@example.com",
    COVERS_BASE_URL: "https://covers.openlibrary.org",
    WIKIPEDIA_BASE_URL: "https://en.wikipedia.org",
    RESEND_BASE_URL: "https://api.resend.com",
    EMAIL_FROM: "Shelfdom <hello@example.com>",
    EMAIL_DAILY_BUDGET: "90",
    CONTACT_MAILING_ADDRESS: "PO Box 0000, Toronto, ON  A1A 1A1",
    VAPID_PUBLIC_KEY: "",
    VAPID_SUBJECT: "mailto:hello@example.com",
    TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    QUEBEC_SIGNUPS_ENABLED: "false",
    AFFILIATE_ENABLED: "false",
    AFFILIATE_INDIGO_URL_TEMPLATE: "",
    AFFILIATE_KOBO_URL_TEMPLATE: "",
    AFFILIATE_AMAZON_TAG: "",
    SENTRY_DSN: "",
    ADMIN_EMAILS: "founder@example.com",
    ...overrides,
  } as Bindings;
}

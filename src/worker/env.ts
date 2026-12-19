/**
 * Worker bindings and startup environment validation (SPEC.md §6.8, §8.3).
 * The environment is parsed with Zod on first use per isolate and the Worker
 * fails closed (`500 CONFIG_INVALID`, logged by key name only) when anything
 * required is missing or malformed.
 */
import type { Context } from "hono";
import { z } from "zod";
import {
  EMAIL_DAILY_BUDGET,
  GEMINI_DAILY_REQUEST_BUDGET,
  SCAN_DAILY_LIMIT_PER_USER,
} from "../shared/constants.ts";
import type { Db } from "./db/client.ts";
import type { UserRow } from "./db/schema.ts";
import type { JobMessage } from "./jobs/messages.ts";
import { AppError } from "./lib/app-error.ts";
import type { Logger } from "./lib/logger.ts";

declare const __APP_VERSION__: string;

/** Release identifier (package version + git SHA), injected at build time. */
export const APP_VERSION: string = __APP_VERSION__;

/** Raw bindings as Cloudflare provides them (wrangler.jsonc + secrets). */
export interface Bindings {
  DB: D1Database;
  ASSETS: Fetcher;
  /** §6.6 rate limiters (Workers Rate Limiting binding). */
  RL_AUTH: RateLimit;
  RL_READ: RateLimit;
  RL_WRITE: RateLimit;
  /** §6.6 RL_MESSAGE: 20 messages or new conversations per member per minute. */
  RL_MESSAGE: RateLimit;
  /** §6.6 RL_SCAN: 3 shelf uploads per member per minute. */
  RL_SCAN: RateLimit;
  /** §4.8 job queue producer (`shelfdom-jobs`). */
  JOBS: Queue<JobMessage>;
  APP_ENV: string;
  APP_ORIGIN: string;
  APP_DOMAIN: string;
  LEGAL_TERMS_VERSION: string;
  LEGAL_PRIVACY_VERSION: string;
  GEMINI_MODEL: string;
  GEMINI_BASE_URL: string;
  GEMINI_DAILY_REQUEST_BUDGET: string;
  SCAN_DAILY_LIMIT_PER_USER: string;
  OPEN_LIBRARY_BASE_URL: string;
  OPEN_LIBRARY_CONTACT_EMAIL: string;
  COVERS_BASE_URL: string;
  WIKIPEDIA_BASE_URL: string;
  RESEND_BASE_URL: string;
  EMAIL_FROM: string;
  EMAIL_DAILY_BUDGET: string;
  CONTACT_MAILING_ADDRESS: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_SUBJECT: string;
  TURNSTILE_SITE_KEY: string;
  QUEBEC_SIGNUPS_ENABLED: string;
  AFFILIATE_ENABLED: string;
  AFFILIATE_INDIGO_URL_TEMPLATE: string;
  AFFILIATE_KOBO_URL_TEMPLATE: string;
  AFFILIATE_AMAZON_TAG: string;
  SENTRY_DSN: string;
  ADMIN_EMAILS: string;
  // Secrets (§8.3): `wrangler secret put`, or `.dev.vars` locally.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  LOG_HASH_SALT?: string;
  GEMINI_API_KEY?: string;
  /** HMAC key for one-click digest unsubscribe links (§4.7.17, §6.11.5). */
  UNSUBSCRIBE_SIGNING_KEY?: string;
  /** Optional: enables the Google Books fallback catalogue (FR-CAT-01). */
  GOOGLE_BOOKS_API_KEY?: string;
  /** Optional: Web Push stays off until both VAPID keys are set (FR-NOTIF-02). */
  VAPID_PRIVATE_KEY_JWK?: string;
}

const booleanString = z.enum(["true", "false"]).transform((value) => value === "true");
const positiveIntString = (fallback: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive()).default(fallback);
const httpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ""));
const optionalString = z
  .string()
  .default("")
  .transform((value) => (value.trim() === "" ? null : value.trim()));

/** Secrets every deployed environment must have; local development may leave them empty. */
const DEPLOYED_SECRETS = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "RESEND_API_KEY",
  "TURNSTILE_SECRET_KEY",
  "LOG_HASH_SALT",
  "GEMINI_API_KEY",
  "UNSUBSCRIBE_SIGNING_KEY",
] as const;

export const configSchema = z
  .object({
    APP_ENV: z.enum(["development", "staging", "production"]),
    APP_ORIGIN: httpUrl,
    APP_DOMAIN: z.string().min(1),
    LEGAL_TERMS_VERSION: z.string().min(1),
    LEGAL_PRIVACY_VERSION: z.string().min(1),
    GEMINI_MODEL: z.string().min(1),
    GEMINI_BASE_URL: httpUrl,
    GEMINI_DAILY_REQUEST_BUDGET: positiveIntString(GEMINI_DAILY_REQUEST_BUDGET),
    SCAN_DAILY_LIMIT_PER_USER: positiveIntString(SCAN_DAILY_LIMIT_PER_USER),
    OPEN_LIBRARY_BASE_URL: httpUrl,
    OPEN_LIBRARY_CONTACT_EMAIL: z.email(),
    COVERS_BASE_URL: httpUrl,
    WIKIPEDIA_BASE_URL: httpUrl,
    RESEND_BASE_URL: httpUrl,
    EMAIL_FROM: z.string().min(3),
    EMAIL_DAILY_BUDGET: positiveIntString(EMAIL_DAILY_BUDGET),
    CONTACT_MAILING_ADDRESS: z.string().min(1),
    VAPID_PUBLIC_KEY: optionalString,
    VAPID_SUBJECT: z
      .string()
      .startsWith("mailto:")
      .or(z.url({ protocol: /^https$/ })),
    TURNSTILE_SITE_KEY: z.string().min(1),
    QUEBEC_SIGNUPS_ENABLED: booleanString,
    AFFILIATE_ENABLED: booleanString,
    AFFILIATE_INDIGO_URL_TEMPLATE: optionalString,
    AFFILIATE_KOBO_URL_TEMPLATE: optionalString,
    AFFILIATE_AMAZON_TAG: optionalString,
    SENTRY_DSN: optionalString.pipe(z.url().nullable()),
    ADMIN_EMAILS: z
      .string()
      .transform((value) =>
        value
          .split(",")
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.email())),
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    RESEND_API_KEY: optionalString,
    TURNSTILE_SECRET_KEY: optionalString,
    LOG_HASH_SALT: optionalString,
    GEMINI_API_KEY: optionalString,
    UNSUBSCRIBE_SIGNING_KEY: optionalString,
    GOOGLE_BOOKS_API_KEY: optionalString,
    VAPID_PRIVATE_KEY_JWK: optionalString,
  })
  .superRefine((config, ctx) => {
    if (config.APP_ENV === "development") return;
    for (const key of DEPLOYED_SECRETS) {
      if (config[key] === null) ctx.addIssue({ code: "custom", path: [key], message: "required" });
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

const cache = new WeakMap<object, AppConfig>();

/**
 * Parse the environment once per isolate (cached by the bindings object).
 * Throws `AppError("CONFIG_INVALID")` listing only the failing key names.
 */
export function loadConfig(env: Bindings, logger?: Logger): AppConfig {
  const cached = cache.get(env);
  if (cached) return cached;
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    logger?.error("config_invalid", { keys });
    throw new AppError("CONFIG_INVALID");
  }
  cache.set(env, parsed.data);
  return parsed.data;
}

/** Per-request variables set by middleware. */
export interface Variables {
  requestId: string;
  logger: Logger;
  /** Injectable clock (§8.1 time control). */
  clock: () => number;
  config: AppConfig;
  /** Set by the error handler so the request log line can carry the code. */
  errorCode: string | undefined;
  /** Pseudonymous member ID for logs (§7.5), or null. */
  userHash: string | null;
  /** Drizzle client over `DB`, created per request by the `session` middleware. */
  db: Db;
  /** The signed-in session and user, or null (`session` middleware, §6.2). */
  auth: AuthState | null;
}

export interface AuthState {
  sessionId: string;
  user: UserRow;
}

export interface AppEnv {
  Bindings: Bindings;
  Variables: Variables;
}

export type AppContext = Context<AppEnv>;

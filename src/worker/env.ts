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
import { AppError } from "./lib/app-error.ts";
import type { Logger } from "./lib/logger.ts";

declare const __APP_VERSION__: string;

/** Release identifier (package version + git SHA), injected at build time. */
export const APP_VERSION: string = __APP_VERSION__;

/** Raw bindings as Cloudflare provides them (wrangler.jsonc + secrets). */
export interface Bindings {
  DB: D1Database;
  ASSETS: Fetcher;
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
}

const booleanString = z.enum(["true", "false"]).transform((value) => value === "true");
const positiveIntString = (fallback: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive()).default(fallback);
const httpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ""));
const optionalString = z
  .string()
  .default("")
  .transform((value) => (value.trim() === "" ? null : value.trim()));

export const configSchema = z.object({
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
}

export interface AppEnv {
  Bindings: Bindings;
  Variables: Variables;
}

export type AppContext = Context<AppEnv>;

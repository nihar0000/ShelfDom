/**
 * Business rules and constants (SPEC.md §2.4).
 * Values marked "env" in the spec can be overridden by an environment variable of
 * the same name; the Worker reads those through `src/worker/env.ts`.
 */

/** env: SCAN_DAILY_LIMIT_PER_USER */
export const SCAN_DAILY_LIMIT_PER_USER = 5;
/** env: GEMINI_DAILY_REQUEST_BUDGET */
export const GEMINI_DAILY_REQUEST_BUDGET = 200;
export const SCAN_MAX_ITEMS = 80;
/** 1.5 MiB */
export const SCAN_IMAGE_MAX_BYTES = 1_572_864;
export const SCAN_IMAGE_MAX_EDGE_PX = 1600;
export const SCAN_RESOLVE_CHUNK = 10;
export const LIBRARY_MAX_COPIES = 5_000;
export const WANTED_MAX_ACTIVE = 50;
export const SAVED_MAX = 200;
export const OFFER_MIN_CENTS = 100;
export const PRICE_MAX_CENTS = 100_000;
export const OFFER_EXPIRY_HOURS = 72;
export const OFFER_MAX_COUNTERS = 3;
export const OPEN_NEGOTIATIONS_MAX = 20;
export const NEW_ACCOUNT_HOURS = 24;
export const NEW_ACCOUNT_DAILY_NEGOTIATIONS = 5;
export const TRADE_AUTOCOMPLETE_DAYS = 14;
export const TRADE_UNCONFIRMED_DAYS = 30;
export const REVIEW_WINDOW_DAYS = 30;
export const REVIEW_EDIT_HOURS = 48;
export const MESSAGE_MAX_CHARS = 2_000;
export const MESSAGE_RATE_PER_MIN = 20;
export const NEW_CONVERSATIONS_PER_DAY = 20;
export const NEW_CONVERSATIONS_PER_DAY_NEW_ACCOUNT = 5;
export const CONVERSATION_GRACE_DAYS = 30;
export const RADIUS_OPTIONS_KM = [5, 10, 25, 50, 100] as const;
export type RadiusKm = (typeof RADIUS_OPTIONS_KM)[number];
export const DEFAULT_RADIUS_KM: RadiusKm = 25;
export const CREST_MIN_WORKS = 10;
export const CREST_TOP_N = 20;
export const CREST_PERCENTILE_MIN_MEMBERS = 200;
export const SESSION_TTL_DAYS = 30;
export const SESSION_REFRESH_THRESHOLD_DAYS = 15;
export const MAGIC_LINK_TTL_MIN = 15;
export const MAGIC_LINK_PER_EMAIL_15MIN = 3;
export const NOTIFICATION_RETENTION_DAYS = 90;
export const SCAN_RETENTION_DAYS = 30;
export const VIEW_RETENTION_DAYS = 30;
export const EXPORT_COOLDOWN_HOURS = 24;
export const HANDLE_CHANGE_COOLDOWN_DAYS = 30;
export const ACCOUNT_PURGE_DAYS = 30;
export const LOAN_NAME_RETENTION_MONTHS = 12;
/** env: EMAIL_DAILY_BUDGET */
export const EMAIL_DAILY_BUDGET = 90;
/** Digests stop when fewer than this many sends remain in the day. */
export const EMAIL_LOGIN_RESERVE = 40;
/** Sign-in links stop once this many emails were sent in the UTC day (§6.6; Resend free cap is 100). */
export const EMAIL_SIGNIN_HARD_CAP = 95;
/** Rate-limit window of the §6.6 bindings, sent as `Retry-After` (seconds). */
export const RATE_LIMIT_PERIOD_SECONDS = 60;

/** API list conventions (§4.6). */
export const PAGE_LIMIT_DEFAULT = 20;
export const PAGE_LIMIT_MAX = 50;

/** Locale and time zone used for every formatted value (§0.1, §3.8 rule 6). */
export const LOCALE = "en-CA";
export const DEFAULT_TIME_ZONE = "America/Toronto";
export const CURRENCY = "CAD";

/** Theme preference storage (§5.2). */
export const THEME_STORAGE_KEY = "sd_theme";
export const THEME_CHOICES = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
/** Candlelight (dark) applies when no choice is saved (§5.2). */
export const DEFAULT_THEME_CHOICE: ThemeChoice = "dark";

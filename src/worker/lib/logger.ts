/**
 * Structured JSON logging (SPEC.md §7.5, §3.8 rule 5).
 * Every log line goes through `redact`, which removes personal data by key at any
 * depth. Never pass emails, message bodies, postal codes, tokens, cookies or
 * images as values under other keys.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

/** Keys removed wherever they appear (case-insensitive exact match). */
const REDACTED_KEYS = new Set([
  "email",
  "body",
  "token",
  "postalcode",
  "cookie",
  "authorization",
  "image",
]);
/** Key fragments that are removed too, as a safety net (for example `sessionToken`). */
const REDACTED_FRAGMENTS = ["token", "email", "cookie", "authorization", "password", "secret"];
const REDACTED = "[redacted]";
const MAX_DEPTH = 8;

function isRedactedKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    REDACTED_KEYS.has(lower) || REDACTED_FRAGMENTS.some((fragment) => lower.includes(fragment))
  );
}

/**
 * Drizzle's query errors read "Failed query: <sql>\nparams: <values>"; the bound
 * values can be emails or postal codes, so they never reach a log line.
 */
function scrubQueryParams(text: string): string {
  return text.replace(/\nparams: [^\n]*/g, "\nparams: [redacted]");
}

/** Deep copy of `value` with sensitive keys replaced by "[redacted]". */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[truncated]";
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubQueryParams(value.message),
      ...(value.stack ? { stack: scrubQueryParams(value.stack) } : {}),
      ...(value.cause === undefined ? {} : { cause: redact(value.cause, depth + 1) }),
    };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = isRedactedKey(key) ? REDACTED : redact(inner, depth + 1);
    }
    return out;
  }
  return value;
}

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger whose lines all carry `fields` (for example the request ID). */
  child(fields: LogFields): Logger;
}

export type LogSink = (level: LogLevel, line: string) => void;

const consoleSink: LogSink = (level, line) => {
  // Workers Logs parses JSON lines written to the console.
  if (level === "error") console.error(line);
  // biome-ignore lint/suspicious/noConsole: this sink is the one place logs reach the console
  else if (level === "warn") console.warn(line);
  // biome-ignore lint/suspicious/noConsole: this sink is the one place logs reach the console
  else console.log(line);
};

export function createLogger(
  base: LogFields = {},
  options: { sink?: LogSink; now?: () => number } = {},
): Logger {
  const sink = options.sink ?? consoleSink;
  const now = options.now ?? Date.now;
  const write = (level: LogLevel, msg: string, fields?: LogFields): void => {
    const entry = redact({ ...base, ...fields }) as LogFields;
    sink(level, JSON.stringify({ ts: new Date(now()).toISOString(), level, msg, ...entry }));
  };
  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (fields) => createLogger({ ...base, ...fields }, options),
  };
}

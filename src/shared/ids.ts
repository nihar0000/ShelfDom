/**
 * Prefixed, time-sortable ULIDs (SPEC.md §4.1, §6.4).
 * Format: `<prefix>_<26 Crockford base32 characters>`; 48 bits of millisecond time
 * followed by 80 bits from `crypto.getRandomValues`.
 */

export const ID_PREFIXES = [
  "usr",
  "wrk",
  "edn",
  "cpy",
  "scn",
  "sci",
  "wnt",
  "cnv",
  "msg",
  "off",
  "trd",
  "rev",
  "lon",
  "ntf",
  "psh",
  "rpt",
  "wtl",
  "aud",
  /** Request IDs in `X-Request-Id` (§4.6). */
  "req",
] as const;

export type IdPrefix = (typeof ID_PREFIXES)[number];
export type PrefixedId<P extends IdPrefix = IdPrefix> = `${P}_${string}`;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const TIME_LENGTH = 10;
const RANDOM_LENGTH = 16;
const MAX_TIME = 2 ** 48 - 1;
const ULID_BODY = "[0-9A-HJKMNP-TV-Z]{26}";

function encodeTime(ms: number): string {
  if (!Number.isInteger(ms) || ms < 0 || ms > MAX_TIME) {
    throw new RangeError("ULID time must be an integer between 0 and 2^48 - 1");
  }
  let remaining = ms;
  let out = "";
  for (let i = 0; i < TIME_LENGTH; i++) {
    const mod = remaining % 32;
    out = CROCKFORD.charAt(mod) + out;
    remaining = (remaining - mod) / 32;
  }
  return out;
}

function encodeRandom(): string {
  // 16 characters x 5 bits = 80 bits. One byte per character keeps it simple; the
  // low 5 bits of a uniform byte are uniform.
  const bytes = new Uint8Array(RANDOM_LENGTH);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) {
    out += CROCKFORD.charAt(byte & 31);
  }
  return out;
}

/** A bare 26-character ULID. `now` is injectable for tests (§8.1 time control). */
export function ulid(now: number = Date.now()): string {
  return encodeTime(now) + encodeRandom();
}

export function newId<P extends IdPrefix>(prefix: P, now: number = Date.now()): PrefixedId<P> {
  return `${prefix}_${ulid(now)}`;
}

/** The validation pattern for one prefix: `^(prefix)_[0-9A-HJKMNP-TV-Z]{26}$` (§6.4). */
export function idPattern(prefix: IdPrefix): RegExp {
  return new RegExp(`^${prefix}_${ULID_BODY}$`);
}

export function isId<P extends IdPrefix>(prefix: P, value: unknown): value is PrefixedId<P> {
  return typeof value === "string" && idPattern(prefix).test(value);
}

/** Milliseconds encoded in the time part of a prefixed ID or bare ULID. */
export function idTimestamp(id: string): number {
  const body = id.includes("_") ? id.slice(id.indexOf("_") + 1) : id;
  if (!new RegExp(`^${ULID_BODY}$`).test(body)) {
    throw new TypeError("Not a valid ULID");
  }
  let ms = 0;
  for (const char of body.slice(0, TIME_LENGTH)) {
    ms = ms * 32 + CROCKFORD.indexOf(char);
  }
  return ms;
}

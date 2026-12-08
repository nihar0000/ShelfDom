/**
 * Time conventions (SPEC.md §0.1, §4.1) and the date display rule (§2.4).
 * Stored: UTC epoch milliseconds. API: ISO 8601 UTC. UI: viewer's local time,
 * default America/Toronto. All wording comes from `Intl`, so nothing here needs
 * translating.
 */
import { DEFAULT_TIME_ZONE, LOCALE } from "./constants.ts";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** ISO 8601 UTC string for an epoch-millisecond timestamp. */
export function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Parse an ISO 8601 string to epoch ms; null when invalid. */
export function fromIso(value: string): number | null {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Day bucket: days since the Unix epoch in UTC (§4.1). */
export function dayBucket(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

/** Calendar date parts of an instant in a time zone. */
function zonedParts(ms: number, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(ms);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** Whole calendar days between two instants as seen in `timeZone` (b - a). */
export function calendarDaysBetween(a: number, b: number, timeZone: string): number {
  const pa = zonedParts(a, timeZone);
  const pb = zonedParts(b, timeZone);
  return Math.round(
    (Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / DAY_MS,
  );
}

const relativeFormatter = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto", style: "short" });

/**
 * §2.4 display rule. Within 7 days: relative ("3 hr. ago", "yesterday").
 * Otherwise "Dec 5" in the current year, or "Dec 5, 2025".
 */
export function formatDisplayDate(
  ms: number,
  now: number,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const elapsed = now - ms;
  if (elapsed >= 0 && elapsed < 7 * DAY_MS) {
    if (elapsed < MINUTE_MS) return relativeFormatter.format(0, "second");
    if (elapsed < HOUR_MS)
      return relativeFormatter.format(-Math.floor(elapsed / MINUTE_MS), "minute");
    const days = calendarDaysBetween(ms, now, timeZone);
    if (days === 0) return relativeFormatter.format(-Math.floor(elapsed / HOUR_MS), "hour");
    return relativeFormatter.format(-days, "day");
  }
  const sameYear = zonedParts(ms, timeZone).year === zonedParts(now, timeZone).year;
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(ms);
}

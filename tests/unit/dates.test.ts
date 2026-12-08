import { describe, expect, it } from "vitest";
import {
  calendarDaysBetween,
  DAY_MS,
  dayBucket,
  formatDisplayDate,
  fromIso,
  HOUR_MS,
  MINUTE_MS,
  toIso,
} from "../../src/shared/dates.ts";

// 2026-12-05 15:00 in Toronto (UTC-5) = 20:00 UTC.
const NOW = Date.UTC(2026, 11, 5, 20, 0, 0);

describe("§0.1 time conventions", () => {
  it("§0.1 converts between epoch milliseconds and ISO 8601 UTC", () => {
    expect(toIso(0)).toBe("1970-01-01T00:00:00.000Z");
    expect(fromIso("2026-12-05T20:00:00.000Z")).toBe(NOW);
    expect(fromIso("not a date")).toBeNull();
  });

  it("§4.1 day buckets count UTC days since the epoch", () => {
    expect(dayBucket(0)).toBe(0);
    expect(dayBucket(DAY_MS - 1)).toBe(0);
    expect(dayBucket(DAY_MS)).toBe(1);
  });

  it("§2.4 counts calendar days in the viewer's time zone", () => {
    const lateEvening = Date.UTC(2026, 11, 5, 4, 30); // Dec 4, 23:30 in Toronto
    expect(calendarDaysBetween(lateEvening, NOW, "America/Toronto")).toBe(1);
    expect(calendarDaysBetween(lateEvening, NOW, "UTC")).toBe(0);
  });
});

describe("§2.4 date display rule", () => {
  it("§2.4 shows relative time within 7 days", () => {
    // Exact wording comes from the platform's ICU data, so compare with Intl itself.
    const rtf = new Intl.RelativeTimeFormat("en-CA", { numeric: "auto", style: "short" });
    expect(formatDisplayDate(NOW - 10_000, NOW)).toBe(rtf.format(0, "second"));
    expect(formatDisplayDate(NOW - 5 * MINUTE_MS, NOW)).toBe(rtf.format(-5, "minute"));
    expect(formatDisplayDate(NOW - 3 * HOUR_MS, NOW)).toBe(rtf.format(-3, "hour"));
    expect(formatDisplayDate(NOW - 20 * HOUR_MS, NOW)).toBe("yesterday");
    expect(formatDisplayDate(NOW - 3 * DAY_MS, NOW)).toBe(rtf.format(-3, "day"));
  });

  it("§2.4 shows 'Dec 5' in the current year and adds the year otherwise", () => {
    expect(formatDisplayDate(Date.UTC(2026, 0, 15, 17), NOW)).toBe("Jan 15");
    expect(formatDisplayDate(Date.UTC(2025, 11, 5, 17), NOW)).toBe("Dec 5, 2025");
  });

  it("§2.4 shows future dates as calendar dates", () => {
    expect(formatDisplayDate(NOW + 2 * DAY_MS, NOW)).toBe("Dec 7");
  });
});

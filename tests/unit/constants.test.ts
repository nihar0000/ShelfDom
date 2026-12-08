import { describe, expect, it } from "vitest";
import * as constants from "../../src/shared/constants.ts";

describe("§2.4 business constants", () => {
  it("§2.4 matches the values in the specification table", () => {
    expect(constants.SCAN_DAILY_LIMIT_PER_USER).toBe(5);
    expect(constants.GEMINI_DAILY_REQUEST_BUDGET).toBe(200);
    expect(constants.SCAN_MAX_ITEMS).toBe(80);
    expect(constants.SCAN_IMAGE_MAX_BYTES).toBe(1.5 * 1024 * 1024);
    expect(constants.SCAN_IMAGE_MAX_EDGE_PX).toBe(1600);
    expect(constants.LIBRARY_MAX_COPIES).toBe(5000);
    expect(constants.WANTED_MAX_ACTIVE).toBe(50);
    expect(constants.SAVED_MAX).toBe(200);
    expect(constants.OFFER_MIN_CENTS).toBe(100);
    expect(constants.PRICE_MAX_CENTS).toBe(100_000);
    expect(constants.OFFER_EXPIRY_HOURS).toBe(72);
    expect(constants.OFFER_MAX_COUNTERS).toBe(3);
    expect(constants.SESSION_TTL_DAYS).toBe(30);
    expect(constants.SESSION_REFRESH_THRESHOLD_DAYS).toBe(15);
    expect(constants.MAGIC_LINK_TTL_MIN).toBe(15);
    expect(constants.EMAIL_DAILY_BUDGET).toBe(90);
    expect(constants.EMAIL_LOGIN_RESERVE).toBe(40);
  });

  it("§2.4 offers the five search radii with 25 km as the default", () => {
    expect(constants.RADIUS_OPTIONS_KM).toEqual([5, 10, 25, 50, 100]);
    expect(constants.RADIUS_OPTIONS_KM).toContain(constants.DEFAULT_RADIUS_KM);
    expect(constants.DEFAULT_RADIUS_KM).toBe(25);
  });

  it("§4.6 paginates at 20 by default and 50 at most", () => {
    expect(constants.PAGE_LIMIT_DEFAULT).toBe(20);
    expect(constants.PAGE_LIMIT_MAX).toBe(50);
  });
});

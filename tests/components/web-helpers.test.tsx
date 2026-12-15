/** Web helpers: display rules (§2.4), scan resize (FR-SCAN-02), barcode pick (FR-BAR-02), E-2.7. */
import { describe, expect, it } from "vitest";
import { pickBookEan } from "../../src/web/lib/barcode.ts";
import { byline, formatPrice, resetsAtOf } from "../../src/web/lib/format.ts";
import { scaledSize } from "../../src/web/lib/image.ts";

describe("web helpers", () => {
  it("§2.4 prices are CAD and 0 is Free; bylines join with commas and 'and'", () => {
    expect(formatPrice(1250)).toContain("12.50");
    expect(formatPrice(0)).toBe("Free");
    expect(byline([])).toBe("");
    expect(byline(["A"])).toBe("A");
    expect(byline(["A", "B", "C"])).toBe("A, B and C");
  });

  it("FR-SCAN-02 scales the longest edge to 1600 px and never upscales", () => {
    expect(scaledSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(scaledSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("FR-BAR-02 keeps only 13-digit book EANs with a valid checksum", () => {
    expect(pickBookEan(["012345678905", "9780141439519", "9780141439518"])).toBe("9780141439518");
    expect(pickBookEan(["5012345678900"])).toBeNull();
  });

  it("E-2.7 reads resetsAt from error details", () => {
    expect(resetsAtOf({ resetsAt: "2026-12-11T00:00:00.000Z" })).toBe("2026-12-11T00:00:00.000Z");
    expect(resetsAtOf({ resetsAt: 5 })).toBeNull();
    expect(resetsAtOf(null)).toBeNull();
  });
});

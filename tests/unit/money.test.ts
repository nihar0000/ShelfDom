import { describe, expect, it } from "vitest";
import {
  centsToInputValue,
  formatCents,
  isCents,
  parseDollarsToCents,
} from "../../src/shared/money.ts";

describe("§2.4 price display", () => {
  it("§2.4 formats cents as CAD in en-CA and 0 as Free", () => {
    expect(formatCents(1250, "Free")).toBe("$12.50");
    expect(formatCents(100_000, "Free")).toBe("$1,000.00");
    expect(formatCents(0, "Free")).toBe("Free");
  });

  it("§0.1 rejects non-integer or negative cents", () => {
    expect(() => formatCents(12.5, "Free")).toThrow(RangeError);
    expect(() => formatCents(-1, "Free")).toThrow(RangeError);
    expect(() => centsToInputValue(-5)).toThrow(RangeError);
  });

  it("§2.6 validates cents within the price range", () => {
    expect(isCents(0)).toBe(true);
    expect(isCents(100_000)).toBe(true);
    expect(isCents(100_001)).toBe(false);
    expect(isCents(1.5)).toBe(false);
    expect(isCents("100")).toBe(false);
    expect(isCents(500, 400)).toBe(false);
  });

  it("§2.6 parses typed dollar amounts into cents", () => {
    expect(parseDollarsToCents("12")).toBe(1200);
    expect(parseDollarsToCents("12.5")).toBe(1250);
    expect(parseDollarsToCents("$12.50")).toBe(1250);
    expect(parseDollarsToCents(" 1,000 ")).toBe(100_000);
    expect(parseDollarsToCents("0.05")).toBe(5);
    expect(parseDollarsToCents("12.345")).toBeNull();
    expect(parseDollarsToCents("-3")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("")).toBeNull();
  });

  it("§2.6 turns cents back into an input value", () => {
    expect(centsToInputValue(1250)).toBe("12.50");
    expect(centsToInputValue(1205)).toBe("12.05");
    expect(centsToInputValue(1200)).toBe("12");
    expect(centsToInputValue(0)).toBe("0");
  });
});

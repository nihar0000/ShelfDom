/**
 * FSA dataset helpers (SPEC.md §2.4, §4.5, §4.10, FR-ONB-02, FR-ONB-03).
 */
import { describe, expect, it } from "vitest";
import {
  areaLabel,
  fsaDistanceKm,
  fsasWithin,
  haversineKm,
  isQuebecFsa,
  lookupFsa,
  placeLabel,
  toFsa,
} from "../../src/shared/geo/fsa.ts";
import data from "../../src/shared/geo/fsa-data.json" with { type: "json" };

describe("§4.10 bundled dataset", () => {
  it("§4.10 holds about 1,650 FSAs in the documented shape", () => {
    const entries = Object.entries(data);
    expect(entries.length).toBeGreaterThan(1_600);
    for (const [fsa, entry] of entries) {
      expect(fsa).toMatch(/^[A-Z]\d[A-Z]$/);
      expect(entry.pr).toMatch(/^[A-Z]{2}$/);
      expect(entry.lat).toBeGreaterThan(41);
      expect(entry.lng).toBeLessThan(-52);
    }
  });
});

describe("FR-ONB-02 toFsa", () => {
  it("FR-ONB-02 keeps only the first three characters of a valid code", () => {
    expect(toFsa("m1b 2k3")).toBe("M1B");
    expect(toFsa("M1B-2K3")).toBe("M1B");
    expect(toFsa(" K1A ")).toBe("K1A");
    for (const bad of ["12345", "D1B 2K3", "M1B 2K", "M1B2K3X", ""]) expect(toFsa(bad)).toBeNull();
  });
});

describe("FR-ONB-03 lookupFsa and labels", () => {
  it("FR-ONB-03 finds known FSAs and rejects unknown ones", () => {
    expect(lookupFsa("m1b")).toMatchObject({ fsa: "M1B", province: "ON" });
    expect(lookupFsa("M0A")).toBeNull();
    expect(lookupFsa("__proto__")).toBeNull();
  });

  it("§2.4 area label keeps the first neighbourhood in brackets", () => {
    expect(areaLabel("M1B")).toBe("Scarborough (Malvern) area");
    expect(placeLabel("Halifax")).toBe("Halifax area");
    expect(placeLabel("Plateau Mont-Royal Southeast")).toBe("Plateau Mont-Royal Southeast area");
    expect(areaLabel("M0A")).toBeNull();
  });

  it("§4.10 Quebec FSAs start with G, H or J", () => {
    expect(["G1A", "H2X", "J4K"].every(isQuebecFsa)).toBe(true);
    expect(["K1A", "M5V"].some(isQuebecFsa)).toBe(false);
  });
});

describe("§4.5 distances", () => {
  it("§4.5 haversine matches a known distance (Toronto to Montréal ≈ 504 km)", () => {
    const km = haversineKm({ lat: 43.6532, lng: -79.3832 }, { lat: 45.5017, lng: -73.5673 });
    expect(km).toBeGreaterThan(500);
    expect(km).toBeLessThan(510);
    expect(haversineKm({ lat: 1, lng: 1 }, { lat: 1, lng: 1 })).toBe(0);
  });

  it("§4.5 fsaDistanceKm is null for unknown FSAs", () => {
    expect(fsaDistanceKm("M5V", "M5V")).toBe(0);
    expect(fsaDistanceKm("M5V", "K1A")).toBeGreaterThan(300);
    expect(fsaDistanceKm("M5V", "M0A")).toBeNull();
  });

  it("§4.5 fsasWithin includes the origin, grows with the radius and is memoized", () => {
    const near = fsasWithin("M5V", 5);
    const far = fsasWithin("M5V", 25);
    expect(near.get("M5V")).toBe(0);
    expect(far.size).toBeGreaterThan(near.size);
    for (const distance of far.values()) expect(distance).toBeLessThanOrEqual(25);
    expect(fsasWithin("m5v", 5)).toBe(near);
    expect(fsasWithin("M0A", 5).size).toBe(0);
  });
});

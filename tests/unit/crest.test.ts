/** Crest maths (SPEC.md §2.3.16). */
import { describe, expect, it } from "vitest";
import {
  CREST_MIN_WORKS,
  crestScore,
  crestTier,
  nextCrestTier,
  popularity,
  rarity,
  tierRank,
} from "../../src/shared/crest.ts";

describe("Crest", () => {
  it("FR-CREST-01 popularity falls back from reading logs to ratings to editions", () => {
    expect(popularity({ readinglogCount: 40, ratingsCount: 9, editionCount: 3 })).toBe(40);
    expect(popularity({ readinglogCount: null, ratingsCount: 9, editionCount: 3 })).toBe(45);
    expect(popularity({ readinglogCount: null, ratingsCount: null, editionCount: 3 })).toBe(20);
    expect(
      popularity({ readinglogCount: null, ratingsCount: null, editionCount: null }),
    ).toBeNull();
    expect(rarity({ readinglogCount: 0, ratingsCount: null, editionCount: null })).toBe(1);
    expect(rarity({ readinglogCount: 1000, ratingsCount: null, editionCount: null })).toBeCloseTo(
      Math.log(2) / Math.log(1002),
    );
  });

  it("FR-CREST-03 needs 10 works and averages the 20 rarest", () => {
    expect(crestScore(Array(CREST_MIN_WORKS - 1).fill(0.5))).toBeNull();
    expect(crestScore(Array(CREST_MIN_WORKS).fill(0.5))).toBe(0.5);
    // 20 works at 0.3 and 5 commoner works at 0.01: only the 20 rarest count.
    expect(crestScore([...Array(5).fill(0.01), ...Array(20).fill(0.3)])).toBeCloseTo(0.3);
  });

  it("FR-CREST-04 maps scores to tiers at the boundaries", () => {
    expect(crestTier(0)).toBe("squire");
    expect(crestTier(0.0999)).toBe("squire");
    expect(crestTier(0.1)).toBe("knight");
    expect(crestTier(0.1499)).toBe("knight");
    expect(crestTier(0.15)).toBe("baron");
    expect(crestTier(0.2199)).toBe("baron");
    expect(crestTier(0.22)).toBe("duke");
    expect(crestTier(0.3199)).toBe("duke");
    expect(crestTier(0.32)).toBe("sovereign");
    expect(nextCrestTier(0.12)).toEqual({ tier: "baron", threshold: 0.15 });
    expect(nextCrestTier(0.5)).toBeNull();
    expect(tierRank("duke")).toBeGreaterThan(tierRank("knight"));
    expect(tierRank(null)).toBeLessThan(tierRank("squire"));
  });
});

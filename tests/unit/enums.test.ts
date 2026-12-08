import { describe, expect, it } from "vitest";
import {
  COPY_CONDITION,
  CREST_TIER,
  DEMAND_LEVEL,
  isEnumValue,
  OFFER_STATUS,
  USER_STATUS,
} from "../../src/shared/enums.ts";

describe("§4.3 enumerations", () => {
  it("§4.3 orders condition from best to worst", () => {
    expect(COPY_CONDITION).toEqual(["new", "like_new", "very_good", "good", "acceptable"]);
  });

  it("§4.3 lists crest tiers and demand levels in ascending order", () => {
    expect(CREST_TIER).toEqual(["squire", "knight", "baron", "duke", "sovereign"]);
    expect(DEMAND_LEVEL).toEqual(["quiet", "stirring", "in_demand", "hot"]);
  });

  it("§4.3 isEnumValue accepts members and rejects everything else", () => {
    expect(isEnumValue(OFFER_STATUS, "superseded")).toBe(true);
    expect(isEnumValue(OFFER_STATUS, "cancelled")).toBe(false);
    expect(isEnumValue(USER_STATUS, 3)).toBe(false);
    expect(isEnumValue(USER_STATUS, null)).toBe(false);
  });
});

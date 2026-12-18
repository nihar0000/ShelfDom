/** Demand levels (SPEC.md FR-DEM-02, FR-DEM-05), checked at every boundary. */
import { describe, expect, it } from "vitest";
import { type DemandCounts, demandLevel, showsDemandBadge } from "../../src/shared/demand.ts";

const zero: DemandCounts = {
  wantedNearby: 0,
  wantedCanada: 0,
  views7d: 0,
  saves: 0,
  offersOpen: 0,
};
const level = (counts: Partial<DemandCounts>) => demandLevel({ ...zero, ...counts });

describe("FR-DEM-02 demand level", () => {
  it("FR-DEM-02 is quiet with no signals, and just below every threshold", () => {
    expect(level({})).toBe("quiet");
    expect(level({ views7d: 4, wantedCanada: 2, offersOpen: 9 })).toBe("quiet");
  });

  it("FR-DEM-02 hot: wantedNearby ≥ 5, or ≥ 2 with ≥ 2 open offers", () => {
    expect(level({ wantedNearby: 5 })).toBe("hot");
    expect(level({ wantedNearby: 4 })).toBe("in_demand");
    expect(level({ wantedNearby: 2, offersOpen: 2 })).toBe("hot");
    expect(level({ wantedNearby: 2, offersOpen: 1 })).toBe("in_demand");
    expect(level({ wantedNearby: 1, offersOpen: 5 })).toBe("stirring");
  });

  it("FR-DEM-02 in_demand: wantedNearby ≥ 2, saves ≥ 3 or views7d ≥ 25", () => {
    expect(level({ wantedNearby: 2 })).toBe("in_demand");
    expect(level({ saves: 3 })).toBe("in_demand");
    expect(level({ saves: 2 })).toBe("stirring");
    expect(level({ views7d: 25 })).toBe("in_demand");
    expect(level({ views7d: 24 })).toBe("stirring");
  });

  it("FR-DEM-02 stirring: wantedNearby ≥ 1, saves ≥ 1, views7d ≥ 5 or wantedCanada ≥ 3", () => {
    expect(level({ wantedNearby: 1 })).toBe("stirring");
    expect(level({ saves: 1 })).toBe("stirring");
    expect(level({ views7d: 5 })).toBe("stirring");
    expect(level({ wantedCanada: 3 })).toBe("stirring");
    expect(level({ wantedCanada: 2 })).toBe("quiet");
  });

  it("FR-DEM-05 the badge shows from stirring up", () => {
    expect(showsDemandBadge(null)).toBe(false);
    expect(showsDemandBadge("quiet")).toBe(false);
    expect(showsDemandBadge("stirring")).toBe(true);
    expect(showsDemandBadge("hot")).toBe(true);
  });
});

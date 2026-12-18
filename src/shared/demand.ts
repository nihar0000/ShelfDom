/**
 * Seller demand level (SPEC.md FR-DEM-02). Rules are evaluated top to bottom;
 * the first match wins.
 */
import type { DemandLevel } from "./enums.ts";

export interface DemandCounts {
  wantedNearby: number;
  wantedCanada: number;
  views7d: number;
  saves: number;
  offersOpen: number;
}

export function demandLevel(s: DemandCounts): DemandLevel {
  if (s.wantedNearby >= 5 || (s.wantedNearby >= 2 && s.offersOpen >= 2)) return "hot";
  if (s.wantedNearby >= 2 || s.saves >= 3 || s.views7d >= 25) return "in_demand";
  if (s.wantedNearby >= 1 || s.saves >= 1 || s.views7d >= 5 || s.wantedCanada >= 3)
    return "stirring";
  return "quiet";
}

/** FR-DEM-05: library cards show a badge from `stirring` up. */
export function showsDemandBadge(level: DemandLevel | null): boolean {
  return level !== null && level !== "quiet";
}

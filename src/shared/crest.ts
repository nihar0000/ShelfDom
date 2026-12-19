/** Crest maths (SPEC.md §2.3.16, FR-CREST-01 to 05). Shared by the Worker and the share card. */
import type { CrestTier } from "./enums.ts";

export interface PopularityFields {
  readinglogCount: number | null;
  ratingsCount: number | null;
  editionCount: number | null;
}

/** FR-CREST-01 popularity `p`, or null when unknown. */
export function popularity(fields: PopularityFields): number | null {
  if (fields.readinglogCount !== null) return Math.max(0, fields.readinglogCount);
  if (fields.ratingsCount !== null) return Math.max(0, fields.ratingsCount) * 5;
  if (fields.editionCount !== null) return Math.max(0, fields.editionCount - 1) * 10;
  return null;
}

/** FR-CREST-01 `rarity = ln(2) / ln(2 + p)`, in (0, 1]; null when popularity is unknown. */
export function rarity(fields: PopularityFields): number | null {
  const p = popularity(fields);
  return p === null ? null : Math.log(2) / Math.log(2 + p);
}

/** FR-CREST-03: the score needs this many eligible works. */
export const CREST_MIN_WORKS = 10;
/** FR-CREST-03: the score is the mean of this many rarest works. */
export const CREST_TOP_WORKS = 20;
/** FR-CREST-05: percentiles appear once this many members have a score. */
export const CREST_PERCENTILE_MIN_MEMBERS = 200;

/** FR-CREST-04 lower bounds, ascending (initial calibration). */
export const CREST_TIERS: readonly { tier: CrestTier; threshold: number }[] = [
  { tier: "squire", threshold: 0 },
  { tier: "knight", threshold: 0.1 },
  { tier: "baron", threshold: 0.15 },
  { tier: "duke", threshold: 0.22 },
  { tier: "sovereign", threshold: 0.32 },
];

/** FR-CREST-03: mean rarity of the 20 rarest works, or null below 10 eligible works. */
export function crestScore(rarities: readonly number[]): number | null {
  if (rarities.length < CREST_MIN_WORKS) return null;
  const top = [...rarities].sort((a, b) => b - a).slice(0, CREST_TOP_WORKS);
  return top.reduce((sum, value) => sum + value, 0) / top.length;
}

/** FR-CREST-04: the tier for a score. */
export function crestTier(score: number): CrestTier {
  let tier: CrestTier = "squire";
  for (const step of CREST_TIERS) if (score >= step.threshold) tier = step.tier;
  return tier;
}

/** The next tier up and its threshold, or null at Sovereign. */
export function nextCrestTier(score: number): { tier: CrestTier; threshold: number } | null {
  return CREST_TIERS.find((step) => step.threshold > score) ?? null;
}

/** Tier order, for "moved up a tier" (FR-CREST-07). */
export function tierRank(tier: CrestTier | null): number {
  return tier === null ? -1 : CREST_TIERS.findIndex((step) => step.tier === tier);
}

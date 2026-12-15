/**
 * Crest maths (SPEC.md §2.3.16). M3 needs work rarity (FR-CREST-01) for the
 * library's "rarest first" sort; scores and tiers arrive with the Crest (M5).
 */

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

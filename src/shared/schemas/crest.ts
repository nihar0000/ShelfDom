/** The Crest (SPEC.md §4.3 `Crest`, §4.7.4 `GET /me/crest`, FR-CREST). */
import { z } from "zod";
import { CREST_TIER } from "../enums.ts";
import { workSchema } from "./books.ts";

export const crestSchema = z.object({
  eligible: z.boolean(),
  eligibleWorks: z.number().int().nonnegative(),
  worksNeeded: z.number().int().nonnegative(),
  score: z.number().nullable(),
  tier: z.enum(CREST_TIER).nullable(),
  nextTier: z.object({ tier: z.enum(CREST_TIER), threshold: z.number() }).nullable(),
  percentile: z.number().int().min(0).max(100).nullable(),
  rarestFinds: z.array(workSchema).max(3),
  computedAt: z.iso.datetime().nullable(),
});
export type Crest = z.infer<typeof crestSchema>;

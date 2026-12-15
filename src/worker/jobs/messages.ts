/**
 * Queue message shapes (SPEC.md §4.8). Every message is a JSON object with a
 * `type` and `v: 1`. Later milestones add their job types to this union.
 */
import { z } from "zod";
import { SCAN_RESOLVE_CHUNK } from "../../shared/constants.ts";
import { idPattern } from "../../shared/ids.ts";

export const scanResolveMessageSchema = z.object({
  type: z.literal("scan.resolve"),
  v: z.literal(1),
  scanId: z.string().regex(idPattern("scn")),
  itemIds: z
    .array(z.string().regex(idPattern("sci")))
    .min(1)
    .max(SCAN_RESOLVE_CHUNK),
});
export type ScanResolveMessage = z.infer<typeof scanResolveMessageSchema>;

export const jobMessageSchema = z.discriminatedUnion("type", [scanResolveMessageSchema]);
export type JobMessage = z.infer<typeof jobMessageSchema>;

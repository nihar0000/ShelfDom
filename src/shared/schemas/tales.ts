/** Tales (SPEC.md §4.3 `Tale`, §4.7.6 tale routes, FR-TALE). */
import { z } from "zod";
import { TALE_REPORT_REASON, TALE_STATUS } from "../enums.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";

/** FR-TALE-05 source licences; the marker number is fixed by the §13.3 prompt. */
export const TALE_SOURCES = {
  openLibrary: { marker: 1, licence: "Open Library" },
  wikipedia: { marker: 2, licence: "CC BY-SA 4.0" },
} as const;

export const taleSourceSchema = z.object({
  title: z.string(),
  url: z.string(),
  licence: z.string(),
});
export type TaleSource = z.infer<typeof taleSourceSchema>;

/** The `[n]` marker a source answers to. */
export function taleSourceMarker(source: TaleSource): number {
  return source.licence === TALE_SOURCES.wikipedia.licence
    ? TALE_SOURCES.wikipedia.marker
    : TALE_SOURCES.openLibrary.marker;
}

export const taleSchema = z.object({
  workId: z.string(),
  status: z.enum(TALE_STATUS),
  hook: z.string().nullable(),
  facts: z.array(z.string()),
  backstory: z.string().nullable(),
  sources: z.array(taleSourceSchema),
  generatedAt: z.iso.datetime().nullable(),
  retryAfter: z.iso.datetime().nullable(),
});
export type Tale = z.infer<typeof taleSchema>;

export const taleReportSchema = z
  .object({
    reason: z.enum(TALE_REPORT_REASON, { error: VALIDATION_MESSAGES.reportReason }),
    details: cleanString({
      max: 1000,
      message: VALIDATION_MESSAGES.reportDetails,
      multiline: true,
    }).optional(),
  })
  .strict();
export type TaleReportInput = z.infer<typeof taleReportSchema>;

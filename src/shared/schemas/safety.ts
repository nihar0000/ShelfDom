/**
 * Reports, blocks and public profiles (SPEC.md §4.7.5, §4.7.15, FR-SAFE-01
 * to 03, FR-PROF-01 to 04, §2.6).
 */
import { z } from "zod";
import { REPORT_REASON, REPORT_TARGET_TYPE } from "../enums.ts";
import { workSchema } from "./books.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";
import { listingSchema } from "./listings.ts";
import { userPublicSchema } from "./me.ts";
import { reviewSchema } from "./trades.ts";

/** Route parameter: looked up case-insensitively; an unknown handle is a 404, not a 400. */
export const handleParamSchema = z.object({
  handle: z.string().min(1).max(40).toLowerCase(),
});

export const createReportSchema = z
  .object({
    targetType: z.enum(REPORT_TARGET_TYPE),
    targetId: z.string().min(1).max(40),
    reason: z.enum(REPORT_REASON, { error: VALIDATION_MESSAGES.reportReason }),
    details: cleanString({
      max: 1000,
      multiline: true,
      message: VALIDATION_MESSAGES.reportDetails,
    }).optional(),
  })
  .strict();
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const blockMemberSchema = z
  .object({ handle: z.string().min(1).max(40).toLowerCase() })
  .strict();

export const publicProfileSchema = z.object({
  user: userPublicSchema,
  bio: z.string().nullable(),
  listings: z.array(listingSchema),
  shelfPreview: z.array(workSchema),
  reviews: z.array(reviewSchema),
  isBlockedByMe: z.boolean().nullable(),
});
export type PublicProfile = z.infer<typeof publicProfileSchema>;

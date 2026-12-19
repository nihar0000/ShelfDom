/** Admin and moderation (SPEC.md §2.3.19 FR-ADMIN-01 to 03, §4.7.16). */
import { z } from "zod";
import {
  REPORT_REASON_STORED,
  REPORT_RESOLUTION,
  REPORT_STATUS,
  REPORT_TARGET_TYPE_STORED,
  USER_ROLE,
  USER_STATUS,
} from "../enums.ts";
import { idPattern } from "../ids.ts";
import { cleanString } from "./common.ts";
import { userOrFormerSchema, userPublicSchema } from "./me.ts";

export const reportIdSchema = z.string().regex(idPattern("rpt"), { message: "Invalid report." });
export const userIdSchema = z.string().regex(idPattern("usr"), { message: "Invalid member." });

export const adminReportsQuerySchema = z
  .object({
    status: z.enum(REPORT_STATUS).default("open"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;

const noteSchema = cleanString({
  min: 1,
  max: 500,
  multiline: true,
  message: "Write a note of 1 to 500 characters.",
});

export const resolveReportSchema = z
  .object({
    resolution: z.enum(REPORT_RESOLUTION, { error: "Choose an action." }),
    note: noteSchema,
    warningText: cleanString({
      min: 1,
      max: 500,
      multiline: true,
      message: "Write a warning of 1 to 500 characters.",
    }).optional(),
  })
  .strict()
  .refine((value) => value.resolution !== "user_warned" || value.warningText, {
    path: ["warningText"],
    message: "Write the warning the member will see.",
  });
export type ResolveReportInput = z.infer<typeof resolveReportSchema>;

export const suspendSchema = z
  .object({
    reason: cleanString({
      min: 1,
      max: 500,
      multiline: true,
      message: "Write a reason of 1 to 500 characters.",
    }),
  })
  .strict();
export type SuspendInput = z.infer<typeof suspendSchema>;

export const reportAdminSchema = z.object({
  id: z.string(),
  targetType: z.enum(REPORT_TARGET_TYPE_STORED),
  targetId: z.string(),
  targetUser: userOrFormerSchema.nullable(),
  reporter: userOrFormerSchema.nullable(),
  reason: z.enum(REPORT_REASON_STORED),
  details: z.string().nullable(),
  status: z.enum(REPORT_STATUS),
  resolution: z.enum(REPORT_RESOLUTION).nullable(),
  resolutionNote: z.string().nullable(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type ReportAdmin = z.infer<typeof reportAdminSchema>;

/** What the report points at, as the admin needs to judge it (FR-ADMIN-02). */
export const reportTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    displayName: z.string().nullable(),
    bio: z.string().nullable(),
    status: z.enum(USER_STATUS),
  }),
  z.object({
    kind: z.literal("copy"),
    title: z.string(),
    sellerNotes: z.string().nullable(),
    locationHint: z.string().nullable(),
    listed: z.boolean(),
  }),
  z.object({ kind: z.literal("message"), conversationId: z.string(), body: z.string() }),
  z.object({
    kind: z.literal("review"),
    rating: z.number().int(),
    comment: z.string().nullable(),
    removed: z.boolean(),
  }),
  z.object({
    kind: z.literal("tale"),
    workId: z.string(),
    title: z.string(),
    hook: z.string().nullable(),
    backstory: z.string().nullable(),
    reportCount: z.number().int(),
  }),
  z.object({ kind: z.literal("gone") }),
]);
export type ReportTarget = z.infer<typeof reportTargetSchema>;

export const contextMessageSchema = z.object({
  id: z.string(),
  senderHandle: z.string().nullable(),
  kind: z.enum(["text", "system"]),
  body: z.string(),
  createdAt: z.iso.datetime(),
  reported: z.boolean(),
});

export const reportDetailSchema = reportAdminSchema.extend({
  target: reportTargetSchema,
  /** For a message: up to 5 messages on each side of it. */
  context: z.array(contextMessageSchema).nullable(),
});
export type ReportDetail = z.infer<typeof reportDetailSchema>;

export const adminMetricsSchema = z.object({
  members: z.object({
    total: z.number().int(),
    activeToday: z.number().int(),
    active7d: z.number().int(),
  }),
  listingsActive: z.number().int(),
  offersToday: z.number().int(),
  tradesCompleted7d: z.number().int(),
  reportsOpen: z.number().int(),
  ai: z.object({ requestsToday: z.number().int(), budget: z.number().int() }),
  email: z.object({ sentToday: z.number().int(), budget: z.number().int() }),
  generatedAt: z.iso.datetime(),
});
export type AdminMetrics = z.infer<typeof adminMetricsSchema>;

export const adminUserSchema = z.object({
  user: userPublicSchema.extend({
    status: z.enum(USER_STATUS),
    role: z.enum(USER_ROLE),
    suspendedReason: z.string().nullable(),
  }),
  counts: z.object({
    copies: z.number().int(),
    listings: z.number().int(),
    trades: z.number().int(),
    reportsAgainst: z.number().int(),
  }),
  recentReports: z.array(reportAdminSchema),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

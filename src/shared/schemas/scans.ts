/**
 * Shelf scan shapes (SPEC.md §4.7.1 `ScanItem`, `Scan`, `ScanSummary`; §4.7.8;
 * FR-SCAN; §2.6 scan fields).
 */
import { z } from "zod";
import { SCAN_MAX_ITEMS } from "../constants.ts";
import { SCAN_IMAGE_QUALITY, SCAN_ITEM_STATUS, SCAN_STATUS } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { workIdSchema, workSchema } from "./books.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";
import { copySchema } from "./library.ts";

export const scanIdSchema = z.string().regex(idPattern("scn"), { message: "Invalid scan." });
export const scanItemIdSchema = z.string().regex(idPattern("sci"), { message: "Invalid item." });

export const SCAN_LABEL_MAX = 40;
export const shelfLabelSchema = cleanString({
  min: 1,
  max: SCAN_LABEL_MAX,
  message: VALIDATION_MESSAGES.shelfLabel,
});

export const scanUploadQuerySchema = z.object({ shelfLabel: shelfLabelSchema }).strict();

export const scanItemSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  rawTitle: z.string(),
  rawAuthor: z.string().nullable(),
  aiConfidence: z.number(),
  row: z.number().int(),
  orderInRow: z.number().int(),
  status: z.enum(SCAN_ITEM_STATUS),
  match: z.object({ work: workSchema, score: z.number().int() }).nullable(),
  isDuplicate: z.boolean(),
  locationHint: z.string(),
});
export type ScanItem = z.infer<typeof scanItemSchema>;

export const scanSchema = z.object({
  id: z.string(),
  shelfLabel: z.string(),
  status: z.enum(SCAN_STATUS),
  imageQuality: z.enum(SCAN_IMAGE_QUALITY).nullable(),
  detectedCount: z.number().int(),
  resolvedCount: z.number().int(),
  items: z.array(scanItemSchema),
  createdAt: z.iso.datetime(),
});
export type Scan = z.infer<typeof scanSchema>;

export const scanSummarySchema = z.object({
  id: z.string(),
  shelfLabel: z.string(),
  status: z.enum(SCAN_STATUS),
  detectedCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type ScanSummary = z.infer<typeof scanSummarySchema>;

export const scanListQuerySchema = z
  .object({
    status: z.enum(SCAN_STATUS).default("ready"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const scanQuotaSchema = z.object({
  usedToday: z.number().int(),
  limit: z.number().int(),
  resetsAt: z.iso.datetime(),
  globalAvailable: z.boolean(),
});
export type ScanQuota = z.infer<typeof scanQuotaSchema>;

export const confirmScanSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            itemId: scanItemIdSchema,
            action: z.enum(["add", "skip"]),
            workId: workIdSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(SCAN_MAX_ITEMS)
      .refine((items) => new Set(items.map((item) => item.itemId)).size === items.length, {
        message: "Each item can appear once.",
      }),
  })
  .strict();
export type ConfirmScanInput = z.infer<typeof confirmScanSchema>;

export const confirmScanResponseSchema = z.object({
  created: z.number().int(),
  copies: z.array(copySchema),
});
export type ConfirmScanResponse = z.infer<typeof confirmScanResponseSchema>;

/** FR-SCAN-11 row label: "top row", "2nd row", …, "bottom row" (the highest row detected). */
export function rowLabel(row: number, maxRow: number): string {
  if (row === 1) return "top row";
  if (row === maxRow) return "bottom row";
  return `${ordinal(row)} row`;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** FR-SCAN-11: "{shelfLabel} · {rowLabel}, {ordinal} from left", kept within 80 characters. */
export function scanLocationHint(
  shelfLabel: string,
  row: number,
  order: number,
  maxRow: number,
): string {
  return `${shelfLabel} · ${rowLabel(row, maxRow)}, ${ordinal(order)} from left`.slice(0, 80);
}

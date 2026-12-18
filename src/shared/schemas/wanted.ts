/**
 * Wanted list requests (SPEC.md §4.7.9, FR-WANT, §2.6). The `WantedItem`
 * response shape lives in `books.ts` because book pages embed it.
 */
import { z } from "zod";
import { PRICE_MAX_CENTS } from "../constants.ts";
import { WANTED_ALERT_MODE } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { workIdSchema } from "./books.ts";
import { cleanString, radiusSchema, VALIDATION_MESSAGES } from "./common.ts";

export { type WantedItem, wantedItemSchema } from "./books.ts";

export const wantedIdSchema = z.string().regex(idPattern("wnt"), { message: "Invalid entry." });

const maxPriceSchema = z
  .number({ error: VALIDATION_MESSAGES.askingPrice })
  .int({ error: VALIDATION_MESSAGES.askingPrice })
  .min(0, { error: VALIDATION_MESSAGES.askingPrice })
  .max(PRICE_MAX_CENTS, { error: VALIDATION_MESSAGES.askingPrice });
const noteSchema = cleanString({ max: 200, message: VALIDATION_MESSAGES.wantedNote });

export const createWantedSchema = z
  .object({
    workId: workIdSchema,
    maxPriceCents: maxPriceSchema.nullable().optional(),
    radiusKm: radiusSchema.optional(),
    note: noteSchema.optional(),
    alertMode: z.enum(WANTED_ALERT_MODE).optional(),
  })
  .strict();
export type CreateWantedInput = z.infer<typeof createWantedSchema>;

export const patchWantedSchema = z
  .object({
    maxPriceCents: maxPriceSchema.nullable(),
    radiusKm: radiusSchema,
    note: noteSchema.nullable().transform((value) => (value === "" ? null : value)),
    alertMode: z.enum(WANTED_ALERT_MODE),
  })
  .partial()
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "Change at least one field.",
  });
export type PatchWantedInput = z.infer<typeof patchWantedSchema>;

export const wantedListQuerySchema = z
  .object({
    status: z.enum(["active", "fulfilled"]).default("active"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type WantedListQuery = z.infer<typeof wantedListQuerySchema>;

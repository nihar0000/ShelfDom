/**
 * Library shapes (SPEC.md §4.7.1 `Copy`, `LoanSummary`; §4.7.7; FR-LIB; §2.6
 * copy fields) and the book detail response (§4.7.6), which embeds copies.
 */
import { z } from "zod";
import { PRICE_MAX_CENTS } from "../constants.ts";
import {
  COPY_ADDED_VIA,
  COPY_AVAILABILITY,
  COPY_CONDITION,
  COPY_VISIBILITY,
  DEMAND_LEVEL,
  TALE_STATUS,
} from "../enums.ts";
import { idPattern } from "../ids.ts";
import { toIsbn13 } from "../isbn.ts";
import {
  editionIdSchema,
  editionSchema,
  wantedItemSchema,
  workIdSchema,
  workSchema,
} from "./books.ts";
import { cleanString, radiusSchema, VALIDATION_MESSAGES } from "./common.ts";

export const copyIdSchema = z.string().regex(idPattern("cpy"), { message: "Invalid book." });

export const loanSummarySchema = z.object({
  id: z.string(),
  borrowerLabel: z.string(),
  dueAt: z.iso.datetime().nullable(),
  overdue: z.boolean(),
});
export type LoanSummary = z.infer<typeof loanSummarySchema>;

export const copySchema = z.object({
  id: z.string(),
  work: workSchema,
  edition: editionSchema.nullable(),
  visibility: z.enum(COPY_VISIBILITY),
  availability: z.enum(COPY_AVAILABILITY),
  condition: z.enum(COPY_CONDITION).nullable(),
  askingPriceCents: z.number().int().nullable(),
  sellerNotes: z.string().nullable(),
  locationHint: z.string().nullable(),
  hiddenFromProfile: z.boolean(),
  addedVia: z.enum(COPY_ADDED_VIA),
  listedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  demandLevel: z.enum(DEMAND_LEVEL).nullable(),
  activeLoan: loanSummarySchema.nullable(),
});
export type Copy = z.infer<typeof copySchema>;

// §2.6 field rules shared by create and edit.
const conditionSchema = z.enum(COPY_CONDITION, { error: VALIDATION_MESSAGES.condition });
const askingPriceSchema = z
  .number({ error: VALIDATION_MESSAGES.askingPrice })
  .int({ error: VALIDATION_MESSAGES.askingPrice })
  .min(0, { error: VALIDATION_MESSAGES.askingPrice })
  .max(PRICE_MAX_CENTS, { error: VALIDATION_MESSAGES.askingPrice });
const sellerNotesSchema = cleanString({
  max: 500,
  multiline: true,
  message: VALIDATION_MESSAGES.sellerNotes,
});
const locationHintSchema = cleanString({ max: 80, message: VALIDATION_MESSAGES.locationHint });
/** Empty text clears an optional field. */
const emptyToNull = (value: string | null) => (value === "" ? null : value);

export const createCopySchema = z
  .object({
    workId: workIdSchema,
    editionId: editionIdSchema.optional(),
    visibility: z.enum(COPY_VISIBILITY).optional(),
    condition: conditionSchema.optional(),
    askingPriceCents: askingPriceSchema.optional(),
    sellerNotes: sellerNotesSchema.optional(),
    locationHint: locationHintSchema.optional(),
    addedVia: z.enum(["barcode", "search"]),
  })
  .strict();
export type CreateCopyInput = z.infer<typeof createCopySchema>;

export const createCopyResponseSchema = z.object({
  copy: copySchema,
  duplicateOf: z.string().nullable(),
});
export type CreateCopyResponse = z.infer<typeof createCopyResponseSchema>;

export const patchCopySchema = z
  .object({
    visibility: z.enum(COPY_VISIBILITY),
    condition: conditionSchema.nullable(),
    askingPriceCents: askingPriceSchema.nullable(),
    sellerNotes: sellerNotesSchema.nullable().transform(emptyToNull),
    locationHint: locationHintSchema.nullable().transform(emptyToNull),
    hiddenFromProfile: z.boolean(),
    editionId: editionIdSchema.nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "Change at least one field.",
  });
export type PatchCopyInput = z.infer<typeof patchCopySchema>;

export const LIBRARY_SORTS = ["recent", "title", "author", "rarity"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export const libraryListQuerySchema = z
  .object({
    visibility: z.enum(COPY_VISIBILITY).optional(),
    availability: z.enum(COPY_AVAILABILITY).optional(),
    q: cleanString({ min: 1, max: 100, message: VALIDATION_MESSAGES.query }).optional(),
    sort: z.enum(LIBRARY_SORTS).default("recent"),
    limit: z.coerce.number().int().min(1).max(50).default(30),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type LibraryListQuery = z.infer<typeof libraryListQuerySchema>;

/** `GET /library/check`: exactly one of `workId` or `isbn`. */
export const libraryCheckQuerySchema = z
  .object({
    workId: workIdSchema.optional(),
    isbn: z
      .string()
      .transform((value, ctx) => {
        const isbn13 = toIsbn13(value);
        if (!isbn13) {
          ctx.addIssue({ code: "custom", message: VALIDATION_MESSAGES.isbn });
          return z.NEVER;
        }
        return isbn13;
      })
      .optional(),
  })
  .strict()
  .refine((value) => (value.workId === undefined) !== (value.isbn === undefined), {
    message: "Send a workId or an isbn.",
  });

export const libraryCheckResponseSchema = z.object({
  owned: z.boolean(),
  copies: z.array(copySchema),
});
export type LibraryCheckResponse = z.infer<typeof libraryCheckResponseSchema>;

/**
 * `GET /library/:copyId`. `openOffers` holds `Offer` objects; it is parsed with
 * `offerSchema` where used, because `offers.ts` imports this file. `loanHistory`
 * holds the last 5 `Loan` objects (parsed with `loanSchema`, same reason).
 */
export const copyDetailSchema = copySchema.extend({
  openOffers: z.array(z.unknown()),
  loanHistory: z.array(z.unknown()).max(5),
});
export type CopyDetail = z.infer<typeof copyDetailSchema>;

export const bookDetailSchema = z.object({
  work: workSchema,
  editions: z.array(editionSchema).max(10),
  nearby: z
    .object({
      listingCount: z.number().int(),
      radiusKm: radiusSchema,
      fromPriceCents: z.number().int().nullable(),
    })
    .nullable(),
  wantedCount: z.number().int(),
  myCopies: z.array(copySchema).nullable(),
  myWanted: wantedItemSchema.nullable(),
  taleStatus: z.enum(TALE_STATUS).nullable(),
  affiliate: z
    .array(
      z.object({
        retailer: z.enum(["indigo", "kobo", "amazon_ca"]),
        label: z.string(),
        href: z.string(),
      }),
    )
    .nullable(),
});
export type BookDetail = z.infer<typeof bookDetailSchema>;

/**
 * Trades and reviews (SPEC.md §4.7.1 `Trade`, `Review`; §4.7.12; FR-TRD).
 */
import { z } from "zod";
import { TRADE_CANCEL_REASON, TRADE_STATUS } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";
import { userOrFormerSchema } from "./me.ts";
import { copyBriefSchema, offerSchema } from "./offers.ts";

export const tradeIdSchema = z.string().regex(idPattern("trd"), { message: "Invalid trade." });
export const reviewIdSchema = z.string().regex(idPattern("rev"), { message: "Invalid review." });

export const reviewSchema = z.object({
  id: z.string(),
  tradeId: z.string(),
  reviewer: userOrFormerSchema,
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  comment: z.string().nullable(),
  createdAt: z.iso.datetime(),
  editableUntil: z.iso.datetime().nullable(),
});
export type Review = z.infer<typeof reviewSchema>;

export const tradeSchema = z.object({
  id: z.string(),
  offerId: z.string(),
  kind: z.enum(["cash", "swap"]),
  amountCents: z.number().int().nullable(),
  currency: z.literal("CAD"),
  copy: copyBriefSchema,
  swapCopy: copyBriefSchema.nullable(),
  seller: userOrFormerSchema,
  buyer: userOrFormerSchema,
  myRole: z.enum(["buyer", "seller"]),
  status: z.enum(TRADE_STATUS),
  sellerConfirmedAt: z.iso.datetime().nullable(),
  buyerConfirmedAt: z.iso.datetime().nullable(),
  acceptedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  cancelReason: z.enum(TRADE_CANCEL_REASON).nullable(),
  conversationId: z.string().nullable(),
  canConfirm: z.boolean(),
  canCancel: z.boolean(),
  canReview: z.boolean(),
  myReview: reviewSchema.nullable(),
});
export type Trade = z.infer<typeof tradeSchema>;

export const acceptOfferResponseSchema = z.object({
  offer: offerSchema,
  trade: tradeSchema,
});

export const confirmTradeSchema = z.object({ addToShelf: z.boolean() }).strict();
/** `note` is validated but not stored: the trades table has no column for it (§4.4.4). */
export const cancelTradeSchema = z
  .object({
    reason: z.enum(TRADE_CANCEL_REASON),
    note: cleanString({ max: 280, multiline: true }).optional(),
  })
  .strict();

export const tradeListQuerySchema = z
  .object({
    status: z.enum(["arranging", "completed", "closed"]).default("arranging"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type TradeListQuery = z.infer<typeof tradeListQuerySchema>;

const ratingSchema = z
  .number({ error: VALIDATION_MESSAGES.rating })
  .int({ error: VALIDATION_MESSAGES.rating })
  .min(1, { error: VALIDATION_MESSAGES.rating })
  .max(5, { error: VALIDATION_MESSAGES.rating });
const reviewCommentSchema = cleanString({
  max: 500,
  multiline: true,
  message: VALIDATION_MESSAGES.reviewComment,
});

export const createReviewSchema = z
  .object({ rating: ratingSchema, comment: reviewCommentSchema.optional() })
  .strict();
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export const patchReviewSchema = z
  .object({
    rating: ratingSchema,
    comment: reviewCommentSchema.nullable().transform((value) => (value === "" ? null : value)),
  })
  .partial()
  .strict()
  .refine((value) => value.rating !== undefined || value.comment !== undefined, {
    message: "Change at least one field.",
  });
export type PatchReviewInput = z.infer<typeof patchReviewSchema>;

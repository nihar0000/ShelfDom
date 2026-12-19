/**
 * Offers (SPEC.md §4.7.1 `Offer`, `CopyBrief`; §4.7.11; FR-OFF; §2.6).
 */
import { z } from "zod";
import { OFFER_MIN_CENTS, PRICE_MAX_CENTS } from "../constants.ts";
import { COPY_CONDITION, OFFER_DECLINE_REASON, OFFER_KIND, OFFER_STATUS } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { workSchema } from "./books.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";
import { copyIdSchema } from "./library.ts";
import { userOrFormerSchema } from "./me.ts";

export const offerIdSchema = z.string().regex(idPattern("off"), { message: "Invalid offer." });

export const copyBriefSchema = z.object({
  id: z.string(),
  work: workSchema,
  condition: z.enum(COPY_CONDITION).nullable(),
  askingPriceCents: z.number().int().nullable(),
});
export type CopyBrief = z.infer<typeof copyBriefSchema>;

export const offerSchema = z.object({
  id: z.string(),
  negotiationId: z.string(),
  round: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  copy: copyBriefSchema,
  buyer: userOrFormerSchema,
  seller: userOrFormerSchema,
  proposerId: z.string().nullable(),
  recipientId: z.string().nullable(),
  kind: z.enum(OFFER_KIND),
  amountCents: z.number().int().nullable(),
  currency: z.literal("CAD"),
  swapCopy: copyBriefSchema.nullable(),
  message: z.string().nullable(),
  status: z.enum(OFFER_STATUS),
  declineReason: z.enum(OFFER_DECLINE_REASON).nullable(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  conversationId: z.string().nullable(),
  tradeId: z.string().nullable(),
  canRespond: z.boolean(),
  canWithdraw: z.boolean(),
  countersRemaining: z.number().int(),
});
export type Offer = z.infer<typeof offerSchema>;

export const offerAmountSchema = z
  .number({ error: VALIDATION_MESSAGES.offerAmount })
  .int({ error: VALIDATION_MESSAGES.offerAmount })
  .min(OFFER_MIN_CENTS, { error: VALIDATION_MESSAGES.offerAmount })
  .max(PRICE_MAX_CENTS, { error: VALIDATION_MESSAGES.offerAmount });
const offerMessageSchema = cleanString({
  max: 500,
  multiline: true,
  message: VALIDATION_MESSAGES.offerMessage,
});

/** `POST /offers`: cash needs `amountCents`; swap needs `swapCopyId` and no cash (FR-OFF-01). */
export const createOfferSchema = z
  .object({
    copyId: copyIdSchema,
    kind: z.enum(OFFER_KIND),
    amountCents: offerAmountSchema.optional(),
    swapCopyId: copyIdSchema.optional(),
    message: offerMessageSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.kind === "cash") {
      if (value.amountCents === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["amountCents"],
          message: VALIDATION_MESSAGES.offerAmount,
        });
      if (value.swapCopyId !== undefined)
        ctx.addIssue({
          code: "custom",
          path: ["swapCopyId"],
          message: "Cash offers can't include a swap.",
        });
    } else {
      if (value.swapCopyId === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["swapCopyId"],
          message: VALIDATION_MESSAGES.swapCopy,
        });
      if (value.amountCents !== undefined)
        ctx.addIssue({
          code: "custom",
          path: ["amountCents"],
          message: "Swaps can't include cash.",
        });
    }
  });
export type CreateOfferInput = z.infer<typeof createOfferSchema>;

export const declineOfferSchema = z
  .object({ reason: z.enum(OFFER_DECLINE_REASON).optional() })
  .strict();
export const counterOfferSchema = z
  .object({ amountCents: offerAmountSchema, message: offerMessageSchema.optional() })
  .strict();
export type CounterOfferInput = z.infer<typeof counterOfferSchema>;

export const OFFER_BOXES = ["needs_reply", "sent", "closed"] as const;
export type OfferBox = (typeof OFFER_BOXES)[number];
export const offerListQuerySchema = z
  .object({
    box: z.enum(OFFER_BOXES).default("needs_reply"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type OfferListQuery = z.infer<typeof offerListQuerySchema>;

export const offerDetailSchema = z.object({ offer: offerSchema, history: z.array(offerSchema) });
export type OfferDetail = z.infer<typeof offerDetailSchema>;

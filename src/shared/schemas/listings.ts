/**
 * Listings, saved listings and demand signals (SPEC.md §4.7.1 `Listing`,
 * `DemandSignals`; §4.7.10; FR-LIST; FR-DEM).
 */
import { z } from "zod";
import { PRICE_MAX_CENTS } from "../constants.ts";
import { COPY_CONDITION, DEMAND_LEVEL } from "../enums.ts";
import { editionSchema, workSchema } from "./books.ts";
import { cleanString, radiusSchema, VALIDATION_MESSAGES } from "./common.ts";
import { copySchema } from "./library.ts";
import { userPublicSchema } from "./me.ts";

export const fsaQuerySchema = z
  .string()
  .regex(/^[A-Za-z]\d[A-Za-z]$/)
  .transform((value) => value.toUpperCase());

export const listingSchema = z.object({
  copyId: z.string(),
  work: workSchema,
  edition: editionSchema.nullable(),
  kind: z.enum(["for_sale", "open_to_offers"]),
  priceCents: z.number().int().nullable(),
  currency: z.literal("CAD"),
  condition: z.enum(COPY_CONDITION),
  sellerNotes: z.string().nullable(),
  seller: userPublicSchema,
  areaLabel: z.string(),
  distanceKm: z.number().nullable(),
  listedAt: z.iso.datetime(),
  savedByMe: z.boolean(),
  myOpenOfferId: z.string().nullable(),
});
export type Listing = z.infer<typeof listingSchema>;

export const listingDetailSchema = listingSchema.extend({
  otherListings: z.array(listingSchema).max(6),
});
export type ListingDetail = z.infer<typeof listingDetailSchema>;

export const savedListingSchema = listingSchema.extend({ stillAvailable: z.boolean() });
export type SavedListing = z.infer<typeof savedListingSchema>;

export const LISTING_SORTS = ["nearest", "newest", "price"] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];
export const LISTING_TYPES = ["for_sale", "open_to_offers", "free"] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

const pageFields = {
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(512).optional(),
};

/** `GET /listings` (FR-LIST-01). `fsa` is required for visitors (checked in the route). */
export const listingsQuerySchema = z
  .object({
    fsa: fsaQuerySchema.optional(),
    radiusKm: z.coerce.number().pipe(radiusSchema).optional(),
    q: cleanString({ min: 1, max: 100, message: VALIDATION_MESSAGES.query }).optional(),
    minCondition: z.enum(COPY_CONDITION).optional(),
    maxPriceCents: z.coerce.number().int().min(0).max(PRICE_MAX_CENTS).optional(),
    type: z.enum(LISTING_TYPES).optional(),
    sort: z.enum(LISTING_SORTS).default("nearest"),
    ...pageFields,
  })
  .strict();
export type ListingsQuery = z.infer<typeof listingsQuerySchema>;

/** `GET /books/:workId/listings`. */
export const workListingsQuerySchema = z
  .object({
    fsa: fsaQuerySchema.optional(),
    radiusKm: z.coerce.number().pipe(radiusSchema).optional(),
    sort: z.enum(LISTING_SORTS).default("nearest"),
    ...pageFields,
  })
  .strict();
export type WorkListingsQuery = z.infer<typeof workListingsQuerySchema>;

export const listingDetailQuerySchema = z.object({ fsa: fsaQuerySchema.optional() }).strict();

export const demandSignalsSchema = z.object({
  wantedNearby: z.number().int(),
  wantedCanada: z.number().int(),
  views7d: z.number().int(),
  saves: z.number().int(),
  offersOpen: z.number().int(),
  level: z.enum(DEMAND_LEVEL),
});
export type DemandSignals = z.infer<typeof demandSignalsSchema>;

/** `GET /library/wanted-from-shelf` (FR-DEM-03). */
export const wantedFromShelfSchema = z.object({
  items: z.array(z.object({ copy: copySchema, demand: demandSignalsSchema })).max(10),
});
export type WantedFromShelf = z.infer<typeof wantedFromShelfSchema>;

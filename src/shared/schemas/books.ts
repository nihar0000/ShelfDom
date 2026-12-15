/**
 * Catalogue shapes (SPEC.md §4.7.1 `Cover`, `Work`, `Edition`, `WantedItem`;
 * §4.7.6 books endpoints).
 */
import { z } from "zod";
import { EDITION_FORMAT, WANTED_ALERT_MODE, WANTED_STATUS } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { cleanString, radiusSchema, VALIDATION_MESSAGES } from "./common.ts";

export const workIdSchema = z.string().regex(idPattern("wrk"), { message: "Invalid book." });
export const editionIdSchema = z.string().regex(idPattern("edn"), { message: "Invalid edition." });

export const coverSchema = z.object({
  small: z.url(),
  medium: z.url(),
  large: z.url(),
});
export type Cover = z.infer<typeof coverSchema>;

export const workSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  authors: z.array(z.string()),
  firstPublishYear: z.number().int().nullable(),
  cover: coverSchema.nullable(),
  slug: z.string(),
  description: z.string().nullable(),
  rarity: z.number().nullable(),
});
export type Work = z.infer<typeof workSchema>;

export const editionSchema = z.object({
  id: z.string(),
  workId: z.string(),
  isbn13: z.string().nullable(),
  publisher: z.string().nullable(),
  publishDate: z.string().nullable(),
  format: z.enum(EDITION_FORMAT).nullable(),
  pageCount: z.number().int().nullable(),
  cover: coverSchema.nullable(),
});
export type Edition = z.infer<typeof editionSchema>;

export const wantedItemSchema = z.object({
  id: z.string(),
  work: workSchema,
  maxPriceCents: z.number().int().nullable(),
  radiusKm: radiusSchema,
  note: z.string().nullable(),
  alertMode: z.enum(WANTED_ALERT_MODE),
  status: z.enum(WANTED_STATUS),
  matchCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type WantedItem = z.infer<typeof wantedItemSchema>;

export const BOOK_SEARCH_LIMIT_MAX = 20;
export const BOOK_SEARCH_LIMIT_DEFAULT = 10;
export const BOOK_QUERY_MIN = 2;
export const BOOK_QUERY_MAX = 100;

/** `GET /books/search`. A query under 2 characters is `400 QUERY_TOO_SHORT` (checked in the route). */
export const bookSearchQuerySchema = z
  .object({
    q: cleanString({ max: BOOK_QUERY_MAX, message: VALIDATION_MESSAGES.query }),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(BOOK_SEARCH_LIMIT_MAX)
      .default(BOOK_SEARCH_LIMIT_DEFAULT),
  })
  .strict();

export const bookSearchResultSchema = workSchema.extend({ ownedByMe: z.boolean().nullable() });
export type BookSearchResult = z.infer<typeof bookSearchResultSchema>;
export const bookSearchResponseSchema = z.object({ items: z.array(bookSearchResultSchema) });
export type BookSearchResponse = z.infer<typeof bookSearchResponseSchema>;

export const isbnLookupResponseSchema = z.object({ work: workSchema, edition: editionSchema });
export type IsbnLookupResponse = z.infer<typeof isbnLookupResponseSchema>;

export const bookDetailQuerySchema = z
  .object({
    fsa: z
      .string()
      .regex(/^[A-Za-z]\d[A-Za-z]$/)
      .optional(),
  })
  .strict();

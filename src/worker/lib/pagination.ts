/**
 * Cursor pagination (SPEC.md §4.6, §3.8 rule 4).
 * Lists return `{ items, nextCursor }`; `limit` is 1 to 50 (default 20). Cursors
 * are opaque base64url-encoded JSON validated with a per-endpoint Zod schema.
 */
import { z } from "zod";
import { PAGE_LIMIT_DEFAULT, PAGE_LIMIT_MAX } from "../../shared/constants.ts";
import { AppError } from "./app-error.ts";
import { decodeBase64Url, encodeBase64Url } from "./crypto.ts";

export const CURSOR_MAX_LENGTH = 512;

export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(PAGE_LIMIT_MAX).default(PAGE_LIMIT_DEFAULT),
    cursor: z.string().min(1).max(CURSOR_MAX_LENGTH).optional(),
  })
  .strict();
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export function encodeCursor(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

/** Decode and validate a cursor; a malformed cursor is a `400 VALIDATION_FAILED`. */
export function decodeCursor<T extends z.ZodType>(schema: T, cursor: string): z.infer<T> {
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(cursor)));
    const parsed = schema.safeParse(json);
    if (parsed.success) return parsed.data;
  } catch {
    // Falls through to the validation error below.
  }
  throw new AppError("VALIDATION_FAILED", undefined, [
    { path: "cursor", message: "Invalid cursor." },
  ]);
}

/**
 * Build a page from rows fetched with `LIMIT limit + 1`: the extra row only tells
 * us that another page exists.
 */
export function toPage<Row, Item>(
  rows: readonly Row[],
  limit: number,
  toItem: (row: Row) => Item,
  cursorOf: (row: Row) => unknown,
): Page<Item> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(toItem),
    nextCursor: hasMore && last !== undefined ? encodeCursor(cursorOf(last)) : null,
  };
}

/** Catalogue queries (SPEC.md §4.7.6). */
import { useQuery } from "@tanstack/react-query";
import {
  BOOK_QUERY_MIN,
  bookSearchResponseSchema,
  isbnLookupResponseSchema,
} from "../../shared/schemas/books.ts";
import { bookDetailSchema } from "../../shared/schemas/library.ts";
import { api } from "../lib/api.ts";

export const bookKeys = {
  all: ["books"] as const,
  search: (q: string) => ["books", "search", q] as const,
  isbn: (isbn: string) => ["books", "isbn", isbn] as const,
  detail: (workId: string) => ["books", "detail", workId] as const,
};

export function useBookSearch(q: string) {
  const query = q.trim();
  return useQuery({
    queryKey: bookKeys.search(query),
    queryFn: ({ signal }) =>
      api(`/books/search?${new URLSearchParams({ q: query, limit: "20" })}`, {
        schema: bookSearchResponseSchema,
        signal,
      }),
    enabled: query.length >= BOOK_QUERY_MIN,
    staleTime: 60_000,
  });
}

/** Look up a valid ISBN-13 (null disables the query). */
export function useIsbnLookup(isbn13: string | null) {
  return useQuery({
    queryKey: bookKeys.isbn(isbn13 ?? ""),
    queryFn: ({ signal }) =>
      api(`/books/isbn/${isbn13}`, { schema: isbnLookupResponseSchema, signal }),
    enabled: isbn13 !== null,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useBook(workId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: bookKeys.detail(workId),
    queryFn: ({ signal }) => api(`/books/${workId}`, { schema: bookDetailSchema, signal }),
  });
}

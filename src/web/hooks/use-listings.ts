/** Listings, saved listings and book listings (SPEC.md §4.7.10, FR-LIST). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { CopyCondition } from "../../shared/enums.ts";
import {
  type ListingSort,
  type ListingType,
  listingDetailSchema,
  listingSchema,
  savedListingSchema,
} from "../../shared/schemas/listings.ts";
import { api } from "../lib/api.ts";

const listingPageSchema = z.object({
  items: z.array(listingSchema),
  nextCursor: z.string().nullable(),
});
const savedPageSchema = z.object({
  items: z.array(savedListingSchema),
  nextCursor: z.string().nullable(),
});

export interface ListingFilters {
  /** Visitors only (FR-LIST-02); members search from their own FSA. */
  fsa?: string;
  radiusKm?: number;
  q?: string;
  minCondition?: CopyCondition;
  maxPriceCents?: number;
  type?: ListingType;
  sort: ListingSort;
}

export const listingKeys = {
  all: ["listings"] as const,
  search: (filters: ListingFilters) => ["listings", "search", filters] as const,
  detail: (copyId: string) => ["listings", "detail", copyId] as const,
  work: (workId: string) => ["listings", "work", workId] as const,
  saved: ["listings", "saved"] as const,
};

function toParams(record: Record<string, string | number | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record))
    if (value !== undefined && value !== "") params.set(key, String(value));
  return params;
}

/** FR-LIST-01: 20 per page with infinite scroll. */
export function useListings(filters: ListingFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: listingKeys.search(filters),
    queryFn: ({ pageParam, signal }) => {
      const params = toParams({ ...filters, limit: 20, cursor: pageParam ?? undefined });
      return api(`/listings?${params}`, { schema: listingPageSchema, signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled,
  });
}

export function useListing(copyId: string, fsa?: string) {
  return useQuery({
    queryKey: [...listingKeys.detail(copyId), fsa ?? null],
    queryFn: ({ signal }) =>
      api(`/listings/${copyId}?${toParams({ fsa })}`, { schema: listingDetailSchema, signal }),
    retry: false,
  });
}

/** Listings of one book near the viewer (book page). */
export function useWorkListings(workId: string, enabled: boolean) {
  return useQuery({
    queryKey: listingKeys.work(workId),
    queryFn: ({ signal }) =>
      api(`/books/${workId}/listings?limit=6`, { schema: listingPageSchema, signal }),
    enabled,
  });
}

export function useSaved() {
  return useInfiniteQuery({
    queryKey: listingKeys.saved,
    queryFn: ({ pageParam, signal }) =>
      api(`/saved?${toParams({ limit: 20, cursor: pageParam ?? undefined })}`, {
        schema: savedPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** FR-LIST-08: save or unsave a listing. */
export function useToggleSave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ copyId, save }: { copyId: string; save: boolean }) =>
      api(`/listings/${copyId}/save`, { method: save ? "PUT" : "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listingKeys.all }),
  });
}

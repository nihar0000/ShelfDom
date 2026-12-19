/** Wanted list (SPEC.md §4.7.9, FR-WANT). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { wantedItemSchema } from "../../shared/schemas/books.ts";
import { listingSchema } from "../../shared/schemas/listings.ts";
import type { CreateWantedInput, PatchWantedInput } from "../../shared/schemas/wanted.ts";
import { api } from "../lib/api.ts";
import { bookKeys } from "./use-books.ts";

const wantedPageSchema = z.object({
  items: z.array(wantedItemSchema),
  nextCursor: z.string().nullable(),
});
const matchPageSchema = z.object({
  items: z.array(listingSchema),
  nextCursor: z.string().nullable(),
});

export const wantedKeys = {
  all: ["wanted"] as const,
  list: ["wanted", "list"] as const,
  detail: (id: string) => ["wanted", "detail", id] as const,
  matches: (id: string) => ["wanted", "matches", id] as const,
};

/** Active entries. `WANTED_MAX` is 50, so one 50-item page holds the whole list. */
export function useWantedList() {
  return useQuery({
    queryKey: wantedKeys.list,
    queryFn: ({ signal }) => api("/wanted?limit=50", { schema: wantedPageSchema, signal }),
  });
}

export function useWanted(id: string) {
  return useQuery({
    queryKey: wantedKeys.detail(id),
    queryFn: ({ signal }) => api(`/wanted/${id}`, { schema: wantedItemSchema, signal }),
    retry: false,
  });
}

export function useWantedMatches(id: string, enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: wantedKeys.matches(id),
    queryFn: ({ pageParam, signal }) =>
      api(`/wanted/${id}/matches?limit=20${pageParam ? `&cursor=${pageParam}` : ""}`, {
        schema: matchPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

function useInvalidateWanted() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: wantedKeys.all }),
      queryClient.invalidateQueries({ queryKey: bookKeys.all }),
    ]);
}

export function useCreateWanted() {
  const invalidate = useInvalidateWanted();
  return useMutation({
    mutationFn: (input: CreateWantedInput) =>
      api("/wanted", { method: "POST", body: input, schema: wantedItemSchema }),
    onSuccess: invalidate,
  });
}

export function usePatchWanted(id: string) {
  const invalidate = useInvalidateWanted();
  return useMutation({
    mutationFn: (patch: PatchWantedInput) =>
      api(`/wanted/${id}`, { method: "PATCH", body: patch, schema: wantedItemSchema }),
    onSuccess: invalidate,
  });
}

export function useRemoveWanted() {
  const invalidate = useInvalidateWanted();
  return useMutation({
    mutationFn: (id: string) => api(`/wanted/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

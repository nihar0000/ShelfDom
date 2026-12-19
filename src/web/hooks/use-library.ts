/** Library queries and mutations (SPEC.md §4.7.7). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { CopyAvailability, CopyVisibility } from "../../shared/enums.ts";
import {
  type Copy,
  type CreateCopyInput,
  copyDetailSchema,
  copySchema,
  createCopyResponseSchema,
  type LibrarySort,
  libraryCheckResponseSchema,
  type PatchCopyInput,
} from "../../shared/schemas/library.ts";
import { demandSignalsSchema, wantedFromShelfSchema } from "../../shared/schemas/listings.ts";
import { api } from "../lib/api.ts";

const libraryPageSchema = z.object({
  items: z.array(copySchema),
  nextCursor: z.string().nullable(),
});

export interface LibraryFilters {
  sort: LibrarySort;
  q?: string;
  visibility?: CopyVisibility;
  availability?: CopyAvailability;
}

export const libraryKeys = {
  all: ["library"] as const,
  list: (filters: LibraryFilters) => ["library", "list", filters] as const,
  copy: (copyId: string) => ["library", "copy", copyId] as const,
  check: (target: string) => ["library", "check", target] as const,
  demand: (copyId: string) => ["library", "demand", copyId] as const,
  wantedFromShelf: ["library", "wanted-from-shelf"] as const,
};

/** FR-LIB-01: 30 per page with infinite scroll. */
export function useLibrary(filters: LibraryFilters) {
  return useInfiniteQuery({
    queryKey: libraryKeys.list(filters),
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ sort: filters.sort, limit: "30" });
      if (filters.q) params.set("q", filters.q);
      if (filters.visibility) params.set("visibility", filters.visibility);
      if (filters.availability) params.set("availability", filters.availability);
      if (pageParam) params.set("cursor", pageParam);
      return api(`/library?${params}`, { schema: libraryPageSchema, signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function useCopy(copyId: string) {
  return useQuery({
    queryKey: libraryKeys.copy(copyId),
    queryFn: ({ signal }) => api(`/library/${copyId}`, { schema: copyDetailSchema, signal }),
  });
}

/** `GET /library/check` by work ID or ISBN (null disables). */
export function useOwnership(target: { workId: string } | { isbn: string } | null) {
  const key = target ? ("workId" in target ? `w:${target.workId}` : `i:${target.isbn}`) : "";
  return useQuery({
    queryKey: libraryKeys.check(key),
    queryFn: ({ signal }) =>
      api(`/library/check?${new URLSearchParams(target ?? {})}`, {
        schema: libraryCheckResponseSchema,
        signal,
      }),
    enabled: target !== null,
  });
}

export function useCreateCopy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCopyInput) =>
      api("/library", { method: "POST", body: input, schema: createCopyResponseSchema }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: libraryKeys.all }),
  });
}

export function usePatchCopy(copyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: PatchCopyInput) =>
      api<Copy>(`/library/${copyId}`, { method: "PATCH", body: patch, schema: copySchema }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: libraryKeys.all }),
  });
}

export function useRemoveCopy(copyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(`/library/${copyId}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: libraryKeys.all }),
  });
}

/** FR-DEM-01: demand signals for one of my copies. */
export function useCopyDemand(copyId: string) {
  return useQuery({
    queryKey: libraryKeys.demand(copyId),
    queryFn: ({ signal }) =>
      api(`/library/${copyId}/demand`, { schema: demandSignalsSchema, signal }),
  });
}

/** FR-DEM-03: my available copies that nearby readers want. */
export function useWantedFromShelf() {
  return useQuery({
    queryKey: libraryKeys.wantedFromShelf,
    queryFn: ({ signal }) =>
      api("/library/wanted-from-shelf", { schema: wantedFromShelfSchema, signal }),
  });
}

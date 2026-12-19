/** Reports, blocks and public profiles (SPEC.md §4.7.5, §4.7.15, FR-SAFE). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { workSchema } from "../../shared/schemas/books.ts";
import { userPublicSchema } from "../../shared/schemas/me.ts";
import { type CreateReportInput, publicProfileSchema } from "../../shared/schemas/safety.ts";
import { reviewSchema } from "../../shared/schemas/trades.ts";
import { api } from "../lib/api.ts";

const blockPageSchema = z.object({
  items: z.array(userPublicSchema),
  nextCursor: z.string().nullable(),
});
const workPageSchema = z.object({ items: z.array(workSchema), nextCursor: z.string().nullable() });
const reviewPageSchema = z.object({
  items: z.array(reviewSchema),
  nextCursor: z.string().nullable(),
});

export const safetyKeys = {
  blocks: ["blocks"] as const,
  profile: (handle: string) => ["profile", handle] as const,
  shelf: (handle: string) => ["profile", handle, "shelf"] as const,
  reviews: (handle: string) => ["profile", handle, "reviews"] as const,
};

export function useReport() {
  return useMutation({
    mutationFn: (input: CreateReportInput) => api("/reports", { method: "POST", body: input }),
  });
}

export function useBlocks() {
  return useQuery({
    queryKey: safetyKeys.blocks,
    queryFn: ({ signal }) => api("/blocks?limit=50", { schema: blockPageSchema, signal }),
  });
}

/** Block or unblock; a block hides listings and conversations, so refresh everything. */
export function useSetBlocked() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ handle, blocked }: { handle: string; blocked: boolean }) =>
      blocked
        ? api("/blocks", { method: "POST", body: { handle } })
        : api(`/blocks/${encodeURIComponent(handle)}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useProfile(handle: string) {
  return useQuery({
    queryKey: safetyKeys.profile(handle),
    queryFn: ({ signal }) =>
      api(`/users/${encodeURIComponent(handle)}`, { schema: publicProfileSchema, signal }),
    retry: false,
  });
}

export function useProfileShelf(handle: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: safetyKeys.shelf(handle),
    queryFn: ({ pageParam, signal }) =>
      api(
        `/users/${encodeURIComponent(handle)}/shelf?limit=24${pageParam ? `&cursor=${pageParam}` : ""}`,
        { schema: workPageSchema, signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled,
  });
}

export function useProfileReviews(handle: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: safetyKeys.reviews(handle),
    queryFn: ({ pageParam, signal }) =>
      api(
        `/users/${encodeURIComponent(handle)}/reviews?limit=20${pageParam ? `&cursor=${pageParam}` : ""}`,
        { schema: reviewPageSchema, signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled,
  });
}

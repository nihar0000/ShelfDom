/** Tales (SPEC.md §4.7.6, FR-TALE). Polls every 3 s while the scribe is writing. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type TaleReportInput, taleSchema } from "../../shared/schemas/tales.ts";
import { api } from "../lib/api.ts";
import { bookKeys } from "./use-books.ts";

const POLL_MS = 3_000;

export const taleKeys = { detail: (workId: string) => ["tale", workId] as const };

export function useTale(workId: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: taleKeys.detail(workId),
    queryFn: ({ signal }) => api(`/books/${workId}/tale`, { schema: taleSchema, signal }),
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === "generating" ? POLL_MS : false),
  });
}

export function useRequestTale(workId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(`/books/${workId}/tale`, { method: "POST", schema: taleSchema }),
    onSuccess: (tale) => {
      queryClient.setQueryData(taleKeys.detail(workId), tale);
      void queryClient.invalidateQueries({ queryKey: bookKeys.detail(workId) });
    },
  });
}

/** SPEC 1.0.8: report a ready Tale to the moderators. */
export function useReportTale(workId: string) {
  return useMutation({
    mutationFn: (input: TaleReportInput) =>
      api(`/books/${workId}/tale/report`, { method: "POST", body: input }),
  });
}

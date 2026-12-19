/** Notifications and unread counts (SPEC.md §4.7.14, FR-NOTIF-01, PERF-08). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  type MarkReadInput,
  notificationSchema,
  unreadCountsSchema,
} from "../../shared/schemas/notifications.ts";
import { api } from "../lib/api.ts";
import { usePageVisible } from "./use-page-visible.ts";
import { INBOX_POLL_MS } from "./use-polling.ts";

const notificationPageSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.string().nullable(),
});

export const notificationKeys = {
  all: ["notifications"] as const,
  list: ["notifications", "list"] as const,
  unread: ["notifications", "unread"] as const,
};

/** Bell and Messages badges: every 60 s, only while the tab is visible (PERF-08). */
export function useUnreadCounts(enabled = true) {
  const visible = usePageVisible();
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: ({ signal }) =>
      api("/notifications/unread-count", { schema: unreadCountsSchema, signal }),
    enabled,
    refetchInterval: visible ? INBOX_POLL_MS : false,
    refetchOnWindowFocus: true,
  });
}

export function useNotifications() {
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ pageParam, signal }) =>
      api(`/notifications?limit=20${pageParam ? `&cursor=${pageParam}` : ""}`, {
        schema: notificationPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: MarkReadInput) =>
      api("/notifications/read", { method: "POST", body: input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

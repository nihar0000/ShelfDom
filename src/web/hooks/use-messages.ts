/**
 * Conversations and messages (SPEC.md §4.7.13, FR-MSG-01 to 05). An open
 * thread polls `…/messages?after=<lastId>` on the FR-MSG-04 cadence; sends
 * carry a client ID so a retry never posts twice (FR-MSG-03).
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { z } from "zod";
import {
  conversationSchema,
  type Message,
  type MessagesPage,
  messageSchema,
  messagesPageSchema,
} from "../../shared/schemas/messages.ts";
import { api } from "../lib/api.ts";
import { notificationKeys } from "./use-notifications.ts";
import { usePageVisible } from "./use-page-visible.ts";
import { INBOX_POLL_MS, MESSAGE_POLLING, usePolling } from "./use-polling.ts";

const conversationPageSchema = z.object({
  items: z.array(conversationSchema),
  nextCursor: z.string().nullable(),
});
const startResponseSchema = z.object({ conversation: conversationSchema, message: messageSchema });

export const conversationKeys = {
  all: ["conversations"] as const,
  list: ["conversations", "list"] as const,
  detail: (id: string) => ["conversations", "detail", id] as const,
  messages: (id: string) => ["conversations", "messages", id] as const,
};

/** FR-MSG-04: the inbox refreshes on focus and every 60 s while visible. */
export function useConversations() {
  const visible = usePageVisible();
  return useInfiniteQuery({
    queryKey: conversationKeys.list,
    queryFn: ({ pageParam, signal }) =>
      api(`/conversations?limit=20${pageParam ? `&cursor=${pageParam}` : ""}`, {
        schema: conversationPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: visible ? INBOX_POLL_MS : false,
    refetchOnWindowFocus: true,
  });
}

export function useConversation(id: string) {
  return useQuery({
    queryKey: conversationKeys.detail(id),
    queryFn: ({ signal }) => api(`/conversations/${id}`, { schema: conversationSchema, signal }),
    retry: false,
  });
}

/** Append messages not already present, keeping ID (ULID) order. */
function merge(existing: readonly Message[], incoming: readonly Message[]): Message[] {
  const seen = new Set(existing.map((m) => m.id));
  const added = incoming.filter((m) => !seen.has(m.id));
  if (added.length === 0) return [...existing];
  return [...existing, ...added].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The newest page, then polling for newer messages and loading older ones on demand. */
export function useMessageThread(conversationId: string) {
  const queryClient = useQueryClient();
  const key = conversationKeys.messages(conversationId);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api(`/conversations/${conversationId}/messages?limit=30`, {
        schema: messagesPageSchema,
        signal,
      }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const items = query.data?.items ?? [];
  const lastId = items.at(-1)?.id ?? null;

  const append = useCallback(
    (incoming: readonly Message[]) =>
      queryClient.setQueryData<MessagesPage>(key, (page) =>
        page ? { ...page, items: merge(page.items, incoming) } : page,
      ),
    [queryClient, key],
  );

  const pollNewer = useCallback(() => {
    if (!lastId) {
      void query.refetch();
      return;
    }
    void api(`/conversations/${conversationId}/messages?after=${lastId}&limit=50`, {
      schema: messagesPageSchema,
    })
      .then((page) => append(page.items))
      // A failed poll is retried on the next tick; nothing to show the member.
      .catch(() => undefined);
  }, [append, conversationId, lastId, query]);

  usePolling(pollNewer, lastId, { ...MESSAGE_POLLING, enabled: query.isSuccess });

  const loadOlder = useCallback(async () => {
    const first = items[0]?.id;
    if (!first) return;
    setLoadingOlder(true);
    try {
      const page = await api(`/conversations/${conversationId}/messages?before=${first}&limit=30`, {
        schema: messagesPageSchema,
      });
      queryClient.setQueryData<MessagesPage>(key, (current) =>
        current
          ? { items: merge(page.items, current.items), hasMoreBefore: page.hasMoreBefore }
          : current,
      );
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, items, key, queryClient]);

  return { ...query, items, loadOlder, loadingOlder, append };
}

export interface OutgoingMessage {
  clientId: string;
  body: string;
  status: "sending" | "failed";
}

/**
 * FR-MSG-03 sends: shown at once as "sending", moved into the thread when the
 * server confirms, or kept as "failed" with a retry that reuses the client ID.
 */
export function useSendMessage(conversationId: string, onSent: (message: Message) => void) {
  const queryClient = useQueryClient();
  const [outbox, setOutbox] = useState<OutgoingMessage[]>([]);

  const deliver = useCallback(
    async (clientId: string, body: string) => {
      setOutbox((items) => [
        ...items.filter((item) => item.clientId !== clientId),
        { clientId, body, status: "sending" },
      ]);
      try {
        const message = await api(`/conversations/${conversationId}/messages`, {
          method: "POST",
          body: { body, clientId },
          schema: messageSchema,
        });
        setOutbox((items) => items.filter((item) => item.clientId !== clientId));
        onSent(message);
        void queryClient.invalidateQueries({ queryKey: conversationKeys.list });
        return true;
      } catch (error) {
        setOutbox((items) =>
          items.map((item) =>
            item.clientId === clientId ? { ...item, status: "failed" as const } : item,
          ),
        );
        throw error;
      }
    },
    [conversationId, onSent, queryClient],
  );

  return {
    outbox,
    send: (body: string) => deliver(crypto.randomUUID(), body),
    retry: (clientId: string) => {
      const item = outbox.find((entry) => entry.clientId === clientId);
      return item ? deliver(item.clientId, item.body) : Promise.resolve(false);
    },
  };
}

/** "Ask a question" from a listing (FR-MSG-01). */
export function useStartConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { copyId: string; body: string }) =>
      api("/conversations", {
        method: "POST",
        body: { ...input, clientId: crypto.randomUUID() },
        schema: startResponseSchema,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: conversationKeys.all }),
  });
}

/** FR-MSG-05: move the read marker and refresh the badges. */
export function useMarkConversationRead(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (lastMessageId: string) =>
      api(`/conversations/${conversationId}/read`, {
        method: "POST",
        body: { lastMessageId },
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: notificationKeys.unread }),
        queryClient.invalidateQueries({ queryKey: conversationKeys.list }),
      ]),
  });
}

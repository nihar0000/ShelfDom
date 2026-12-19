/** Offers, trades and reviews (SPEC.md §4.7.11, §4.7.12, FR-OFF, FR-TRD). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { OfferDeclineReason, TradeCancelReason } from "../../shared/enums.ts";
import {
  type CounterOfferInput,
  type CreateOfferInput,
  type OfferBox,
  offerDetailSchema,
  offerSchema,
} from "../../shared/schemas/offers.ts";
import {
  acceptOfferResponseSchema,
  type CreateReviewInput,
  type PatchReviewInput,
  reviewSchema,
  type TradeListQuery,
  tradeSchema,
} from "../../shared/schemas/trades.ts";
import { api } from "../lib/api.ts";
import { libraryKeys } from "./use-library.ts";
import { listingKeys } from "./use-listings.ts";

const offerPageSchema = z.object({
  items: z.array(offerSchema),
  nextCursor: z.string().nullable(),
});
const tradePageSchema = z.object({
  items: z.array(tradeSchema),
  nextCursor: z.string().nullable(),
});

export const offerKeys = {
  all: ["offers"] as const,
  box: (box: OfferBox) => ["offers", "box", box] as const,
  detail: (id: string) => ["offers", "detail", id] as const,
};
export const tradeKeys = {
  all: ["trades"] as const,
  list: (status: TradeListQuery["status"]) => ["trades", "list", status] as const,
  detail: (id: string) => ["trades", "detail", id] as const,
};

/** Routes marked Idem in §4.7 need a fresh key per attempt. */
const idem = () => ({ "Idempotency-Key": crypto.randomUUID() });

export function useOffers(box: OfferBox) {
  return useInfiniteQuery({
    queryKey: offerKeys.box(box),
    queryFn: ({ pageParam, signal }) =>
      api(`/offers?box=${box}&limit=20${pageParam ? `&cursor=${pageParam}` : ""}`, {
        schema: offerPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function useOffer(id: string) {
  return useQuery({
    queryKey: offerKeys.detail(id),
    queryFn: ({ signal }) => api(`/offers/${id}`, { schema: offerDetailSchema, signal }),
    retry: false,
  });
}

/** Everything an offer or trade action can change. */
function useInvalidateMarket() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [offerKeys.all, tradeKeys.all, listingKeys.all, libraryKeys.all, ["conversations"]].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export function useCreateOffer() {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: (input: CreateOfferInput) =>
      api("/offers", { method: "POST", body: input, headers: idem(), schema: offerSchema }),
    onSuccess: invalidate,
  });
}

export type OfferAction =
  | { action: "accept" }
  | { action: "decline"; reason?: OfferDeclineReason }
  | { action: "counter"; input: CounterOfferInput }
  | { action: "withdraw" };

/** Accept, decline, counter or withdraw; resolves to the offer the page should show next. */
export function useOfferAction(offerId: string) {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: async (act: OfferAction): Promise<{ offerId: string; tradeId: string | null }> => {
      switch (act.action) {
        case "accept": {
          const { offer, trade } = await api(`/offers/${offerId}/accept`, {
            method: "POST",
            headers: idem(),
            schema: acceptOfferResponseSchema,
          });
          return { offerId: offer.id, tradeId: trade.id };
        }
        case "decline":
          await api(`/offers/${offerId}/decline`, {
            method: "POST",
            body: act.reason ? { reason: act.reason } : {},
            schema: offerSchema,
          });
          return { offerId, tradeId: null };
        case "counter": {
          const next = await api(`/offers/${offerId}/counter`, {
            method: "POST",
            body: act.input,
            headers: idem(),
            schema: offerSchema,
          });
          return { offerId: next.id, tradeId: null };
        }
        case "withdraw":
          await api(`/offers/${offerId}/withdraw`, { method: "POST", schema: offerSchema });
          return { offerId, tradeId: null };
      }
    },
    onSuccess: invalidate,
  });
}

export function useTrades(status: TradeListQuery["status"]) {
  return useQuery({
    queryKey: tradeKeys.list(status),
    queryFn: ({ signal }) =>
      api(`/trades?status=${status}&limit=50`, { schema: tradePageSchema, signal }),
  });
}

export function useTrade(id: string) {
  return useQuery({
    queryKey: tradeKeys.detail(id),
    queryFn: ({ signal }) => api(`/trades/${id}`, { schema: tradeSchema, signal }),
    retry: false,
  });
}

export function useConfirmTrade(id: string) {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: (addToShelf: boolean) =>
      api(`/trades/${id}/confirm`, {
        method: "POST",
        body: { addToShelf },
        headers: idem(),
        schema: tradeSchema,
      }),
    onSuccess: invalidate,
  });
}

export function useCancelTrade(id: string) {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: (input: { reason: TradeCancelReason; note?: string }) =>
      api(`/trades/${id}/cancel`, { method: "POST", body: input, schema: tradeSchema }),
    onSuccess: invalidate,
  });
}

export function useCreateReview(tradeId: string) {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: (input: CreateReviewInput) =>
      api(`/trades/${tradeId}/review`, { method: "POST", body: input, schema: reviewSchema }),
    onSuccess: invalidate,
  });
}

export function usePatchReview(reviewId: string) {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: (input: PatchReviewInput) =>
      api(`/reviews/${reviewId}`, { method: "PATCH", body: input, schema: reviewSchema }),
    onSuccess: invalidate,
  });
}

export function useDeleteReview(reviewId: string) {
  const invalidate = useInvalidateMarket();
  return useMutation({
    mutationFn: () => api(`/reviews/${reviewId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

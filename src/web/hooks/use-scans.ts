/** Shelf scan queries and mutations (SPEC.md §4.7.8, FR-SCAN-08, E-2.9). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import {
  type ConfirmScanInput,
  confirmScanResponseSchema,
  type Scan,
  scanQuotaSchema,
  scanSchema,
  scanSummarySchema,
} from "../../shared/schemas/scans.ts";
import { api, isApiError } from "../lib/api.ts";
import { libraryKeys } from "./use-library.ts";

const scanPageSchema = z.object({
  items: z.array(scanSummarySchema),
  nextCursor: z.string().nullable(),
});

export const scanKeys = {
  all: ["scans"] as const,
  list: ["scans", "list"] as const,
  quota: ["scans", "quota"] as const,
  detail: (scanId: string) => ["scans", "detail", scanId] as const,
};

/** FR-SCAN-08 polling: every 2 s for the first 90 s, then every 5 s, until resolved. */
export const POLL_FAST_MS = 2_000;
export const POLL_SLOW_MS = 5_000;
export const POLL_FAST_WINDOW_MS = 90_000;

export function pollInterval(
  scan: Scan | undefined,
  startedAt: number,
  now: number,
): number | false {
  if (!scan || (scan.status !== "resolving" && scan.status !== "extracting")) return false;
  return now - startedAt < POLL_FAST_WINDOW_MS ? POLL_FAST_MS : POLL_SLOW_MS;
}

export function useScan(scanId: string) {
  const [startedAt] = useState(() => Date.now());
  return useQuery({
    queryKey: scanKeys.detail(scanId),
    queryFn: ({ signal }) => api(`/scans/${scanId}`, { schema: scanSchema, signal }),
    refetchInterval: (query) => pollInterval(query.state.data, startedAt, Date.now()),
  });
}

/** E-2.12: ready scans that were never confirmed. */
export function useUnfinishedScans() {
  return useQuery({
    queryKey: scanKeys.list,
    queryFn: ({ signal }) =>
      api("/scans?status=ready&limit=20", { schema: scanPageSchema, signal }),
  });
}

export function useScanQuota() {
  return useQuery({
    queryKey: scanKeys.quota,
    queryFn: ({ signal }) => api("/scans/quota", { schema: scanQuotaSchema, signal }),
  });
}

/** Upload with one automatic retry on a network failure (E-2.9). */
export function useUploadScan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ image, shelfLabel }: { image: Blob; shelfLabel: string }) => {
      const send = () =>
        api(`/scans?${new URLSearchParams({ shelfLabel })}`, {
          method: "POST",
          rawBody: { data: image, contentType: "image/jpeg" },
          schema: scanSchema,
        });
      try {
        return await send();
      } catch (error) {
        if (isApiError(error) && error.code === "NETWORK") return send();
        throw error;
      }
    },
    onSuccess: (scan) => {
      queryClient.setQueryData(scanKeys.detail(scan.id), scan);
      void queryClient.invalidateQueries({ queryKey: scanKeys.quota });
    },
  });
}

export function useConfirmScan(scanId: string) {
  const queryClient = useQueryClient();
  // One key per confirmation attempt, so a retried request isn't applied twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: (input: ConfirmScanInput) =>
      api(`/scans/${scanId}/confirm`, {
        method: "POST",
        body: input,
        headers: { "Idempotency-Key": idempotencyKey },
        schema: confirmScanResponseSchema,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: scanKeys.all });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.all });
    },
  });
}

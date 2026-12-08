/**
 * TanStack Query client (SPEC.md §3.2, §7.2). Per-query stale times are set by
 * the features that use them; these are the safe defaults.
 */
import { QueryClient } from "@tanstack/react-query";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 2,
        refetchOnWindowFocus: false,
      },
      mutations: {
        // Offers and trades are never retried automatically (§5.1 principle 6).
        retry: false,
      },
    },
  });
}

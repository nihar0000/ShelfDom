/**
 * The signed-in account and public config (SPEC.md §4.7.2, §4.7.3), cached by
 * TanStack Query. `null` means a visitor.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { sessionResponseSchema } from "../../shared/schemas/auth.ts";
import { type PublicConfig, publicConfigSchema } from "../../shared/schemas/common.ts";
import type { Me } from "../../shared/schemas/me.ts";
import { api } from "../lib/api.ts";

export const SESSION_KEY = ["session"] as const;
export const CONFIG_KEY = ["config"] as const;

/** Shared by `useSession` and the landing page's deferred check. */
export const sessionQuery = queryOptions({
  queryKey: SESSION_KEY,
  queryFn: async ({ signal }) =>
    (await api("/auth/session", { schema: sessionResponseSchema, signal })).user,
  staleTime: 60_000,
});

export function useSession() {
  return useQuery(sessionQuery);
}

export function useConfig() {
  return useQuery<PublicConfig>({
    queryKey: CONFIG_KEY,
    queryFn: ({ signal }) => api("/config", { schema: publicConfigSchema, signal }),
    staleTime: 5 * 60_000,
  });
}

/** Replace the cached account after a mutation returned a fresh `Me`. */
export function useSetMe() {
  const queryClient = useQueryClient();
  return (me: Me | null) => queryClient.setQueryData(SESSION_KEY, me);
}

/** Sign out this device, or every device (FR-AUTH-07), then go to the front page. */
export function useSignOut(scope: "device" | "everywhere" = "device") {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () =>
      api(scope === "device" ? "/auth/logout" : "/auth/logout-all", { method: "POST" }),
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(SESSION_KEY, null);
      navigate("/", { replace: true });
    },
  });
}

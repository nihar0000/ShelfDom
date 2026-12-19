/** Privacy self-service (SPEC.md FR-PRIV-01, FR-PRIV-02, §4.7.4). */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "../lib/api.ts";
import { SESSION_KEY } from "./use-session.ts";

/** Fetches the export and saves it as `shelfdom-export-<handle>-<date>.json`. */
export function useExportData(handle: string | null) {
  return useMutation({
    mutationFn: async () => {
      const data = await api("/me/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `shelfdom-export-${handle ?? "member"}-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    },
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (confirmHandle: string) =>
      api("/me", { method: "DELETE", body: { confirmHandle } }),
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(SESSION_KEY, null);
      navigate("/", { replace: true });
    },
  });
}

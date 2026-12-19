/** Admin API hooks (SPEC.md §4.7.16, FR-ADMIN-01 to 03). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { ReportStatus } from "../../shared/enums.ts";
import {
  adminMetricsSchema,
  adminUserSchema,
  type ResolveReportInput,
  reportAdminSchema,
  reportDetailSchema,
} from "../../shared/schemas/admin.ts";
import { api } from "../lib/api.ts";

const reportPageSchema = z.object({
  items: z.array(reportAdminSchema),
  nextCursor: z.string().nullable(),
});

export const adminKeys = {
  all: ["admin"] as const,
  metrics: ["admin", "metrics"] as const,
  reports: (status: ReportStatus) => ["admin", "reports", status] as const,
  report: (id: string) => ["admin", "report", id] as const,
  user: (id: string) => ["admin", "user", id] as const,
};

export function useAdminMetrics() {
  return useQuery({
    queryKey: adminKeys.metrics,
    queryFn: ({ signal }) => api("/admin/metrics", { schema: adminMetricsSchema, signal }),
  });
}

export function useAdminReports(status: ReportStatus) {
  return useInfiniteQuery({
    queryKey: adminKeys.reports(status),
    queryFn: ({ pageParam, signal }) =>
      api(`/admin/reports?status=${status}&limit=20${pageParam ? `&cursor=${pageParam}` : ""}`, {
        schema: reportPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function useAdminReport(id: string) {
  return useQuery({
    queryKey: adminKeys.report(id),
    queryFn: ({ signal }) => api(`/admin/reports/${id}`, { schema: reportDetailSchema, signal }),
  });
}

export function useAdminUser(id: string) {
  return useQuery({
    queryKey: adminKeys.user(id),
    queryFn: ({ signal }) => api(`/admin/users/${id}`, { schema: adminUserSchema, signal }),
  });
}

function useInvalidateAdmin() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: adminKeys.all });
}

export function useResolveReport(id: string) {
  const invalidate = useInvalidateAdmin();
  return useMutation({
    mutationFn: (input: ResolveReportInput) =>
      api(`/admin/reports/${id}/resolve`, { method: "POST", body: input }),
    onSuccess: invalidate,
  });
}

export function useSetSuspended(userId: string) {
  const invalidate = useInvalidateAdmin();
  return useMutation({
    mutationFn: (reason: string | null) =>
      reason === null
        ? api(`/admin/users/${userId}/unsuspend`, { method: "POST" })
        : api(`/admin/users/${userId}/suspend`, { method: "POST", body: { reason } }),
    onSuccess: invalidate,
  });
}

/** Lending tracker (SPEC.md §4.7.14, FR-LOAN). */
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { type CreateLoanInput, loanSchema } from "../../shared/schemas/loans.ts";
import { api } from "../lib/api.ts";
import { libraryKeys } from "./use-library.ts";

const loanPageSchema = z.object({ items: z.array(loanSchema), nextCursor: z.string().nullable() });

export const LOAN_TABS = ["lent", "borrowed", "history"] as const;
export type LoanTab = (typeof LOAN_TABS)[number];

const TAB_QUERY: Record<LoanTab, string> = {
  lent: "role=lender&status=active",
  borrowed: "role=borrower&status=active",
  history: "role=lender&status=returned",
};

export const loanKeys = {
  all: ["loans"] as const,
  list: (tab: LoanTab) => ["loans", tab] as const,
};

export function useLoans(tab: LoanTab) {
  return useInfiniteQuery({
    queryKey: loanKeys.list(tab),
    queryFn: ({ pageParam, signal }) =>
      api(`/loans?${TAB_QUERY[tab]}&limit=20${pageParam ? `&cursor=${pageParam}` : ""}`, {
        schema: loanPageSchema,
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** Loans change a copy's availability, so the library refreshes too. */
function useInvalidateLoans() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: loanKeys.all }),
      queryClient.invalidateQueries({ queryKey: libraryKeys.all }),
    ]);
}

export function useLend() {
  const invalidate = useInvalidateLoans();
  return useMutation({
    mutationFn: (input: CreateLoanInput) =>
      api("/loans", { method: "POST", body: input, schema: loanSchema }),
    onSuccess: invalidate,
  });
}

export function useReturnLoan() {
  const invalidate = useInvalidateLoans();
  return useMutation({
    mutationFn: (loanId: string) =>
      api(`/loans/${loanId}/return`, { method: "POST", schema: loanSchema }),
    onSuccess: invalidate,
  });
}

export function useDeleteLoan() {
  const invalidate = useInvalidateLoans();
  return useMutation({
    mutationFn: (loanId: string) => api(`/loans/${loanId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

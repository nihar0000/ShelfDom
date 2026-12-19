/** The member's Crest (SPEC.md §4.7.4 `GET /me/crest`, FR-CREST). */
import { useQuery } from "@tanstack/react-query";
import { crestSchema } from "../../shared/schemas/crest.ts";
import { api } from "../lib/api.ts";

export const crestKeys = { mine: ["crest"] as const };

export function useCrest() {
  return useQuery({
    queryKey: crestKeys.mine,
    queryFn: ({ signal }) => api("/me/crest", { schema: crestSchema, signal }),
  });
}

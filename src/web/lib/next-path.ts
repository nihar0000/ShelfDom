import { isSafeNextPath } from "../../shared/schemas/common.ts";

/** A same-origin return path from `?next=` or the link fragment, or null (§2.1 rule 5). */
export function safeNext(value: string | null | undefined): string | null {
  return value && isSafeNextPath(value) ? value : null;
}

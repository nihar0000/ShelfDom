/**
 * Display rules (SPEC.md §2.4): prices in CAD ("Free" for 0), condition labels,
 * book bylines.
 */
import type { CopyCondition, CopyVisibility } from "../../shared/enums.ts";
import { formatCents } from "../../shared/money.ts";
import { t } from "../i18n/t.ts";

export function formatPrice(cents: number): string {
  return formatCents(cents, t("common.free"));
}

export function conditionLabel(condition: CopyCondition): string {
  return t(`condition.${condition}`);
}

export function visibilityLabel(visibility: CopyVisibility): string {
  return t(`visibility.${visibility}`);
}

/** "Patrick Rothfuss" or "A, B and C"; empty when no author is known. */
export function byline(authors: readonly string[]): string {
  if (authors.length <= 1) return authors[0] ?? "";
  return `${authors.slice(0, -1).join(", ")} ${t("common.and")} ${authors.at(-1)}`;
}

/** E-2.7: a reset instant shown in the member's own time zone ("7:00 p.m."). */
export function formatLocalTime(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );
}

/** `details.resetsAt` from a quota or budget error, if present. */
export function resetsAtOf(details: unknown): string | null {
  if (details && typeof details === "object" && "resetsAt" in details) {
    const value = (details as { resetsAt: unknown }).resetsAt;
    return typeof value === "string" ? value : null;
  }
  return null;
}

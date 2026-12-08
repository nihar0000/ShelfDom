/**
 * Money is always an integer number of cents in Canadian dollars (SPEC.md §0.1).
 * Display rule (§2.4): Intl currency formatting in en-CA; 0 shows as "Free".
 */
import { CURRENCY, LOCALE, PRICE_MAX_CENTS } from "./constants.ts";

export type Cents = number;

const currencyFormatter = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
});

export function isCents(value: unknown, max: number = PRICE_MAX_CENTS): value is Cents {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

/**
 * Format cents for display. `freeLabel` comes from `src/web/i18n/en.ts` so the
 * word "Free" stays with the other interface strings.
 */
export function formatCents(cents: Cents, freeLabel: string): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError("Cents must be a non-negative integer");
  }
  return cents === 0 ? freeLabel : currencyFormatter.format(cents / 100);
}

const DOLLAR_INPUT = /^\$?\s*(\d{1,7})(?:\.(\d{1,2}))?$/;

/**
 * Parse what a member types into a price field ("12", "12.5", "$12.50", "1,000")
 * into cents. Returns null for anything that isn't a plain non-negative amount
 * with at most two decimals.
 */
export function parseDollarsToCents(input: string): Cents | null {
  const cleaned = input.trim().replace(/,/g, "");
  const match = DOLLAR_INPUT.exec(cleaned);
  if (!match) return null;
  const dollars = Number(match[1]);
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const cents = dollars * 100 + Number(fraction);
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Cents to a plain input value: 1250 -> "12.50", 1200 -> "12". */
export function centsToInputValue(cents: Cents): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError("Cents must be a non-negative integer");
  }
  const dollars = Math.floor(cents / 100);
  const remainder = cents % 100;
  return remainder === 0 ? String(dollars) : `${dollars}.${String(remainder).padStart(2, "0")}`;
}

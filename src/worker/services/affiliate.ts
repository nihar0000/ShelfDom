/**
 * "Buy new" affiliate links (SPEC.md §2.3.21 FR-AFF-01 to 03, §4.7.17 `/go`).
 * Off unless `AFFILIATE_ENABLED`; a retailer appears only once its template
 * or tag is configured. No user ID is ever stored.
 */
import { and, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { editions } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { WorkRow } from "./catalog/works-repo.ts";

export const RETAILERS = ["indigo", "kobo", "amazon_ca"] as const;
export type Retailer = (typeof RETAILERS)[number];

const LABEL: Record<Retailer, string> = {
  indigo: "Indigo",
  kobo: "Kobo",
  amazon_ca: "Amazon.ca",
};

export interface AffiliateLink {
  retailer: Retailer;
  label: string;
  href: string;
}

type AffiliateConfig = Pick<
  AppConfig,
  | "AFFILIATE_ENABLED"
  | "AFFILIATE_INDIGO_URL_TEMPLATE"
  | "AFFILIATE_KOBO_URL_TEMPLATE"
  | "AFFILIATE_AMAZON_TAG"
>;

function configured(config: AffiliateConfig, retailer: Retailer): boolean {
  switch (retailer) {
    case "indigo":
      return config.AFFILIATE_INDIGO_URL_TEMPLATE !== null;
    case "kobo":
      return config.AFFILIATE_KOBO_URL_TEMPLATE !== null;
    case "amazon_ca":
      return config.AFFILIATE_AMAZON_TAG !== null;
  }
}

export function isRetailer(value: string): value is Retailer {
  return (RETAILERS as readonly string[]).includes(value);
}

/** FR-AFF-01: the links for a work, or null when affiliates are off or none is configured. */
export function affiliateLinks(config: AffiliateConfig, workId: string): AffiliateLink[] | null {
  if (!config.AFFILIATE_ENABLED) return null;
  const links = RETAILERS.filter((retailer) => configured(config, retailer)).map((retailer) => ({
    retailer,
    label: LABEL[retailer],
    href: `/go/${retailer}/${workId}`,
  }));
  return links.length > 0 ? links : null;
}

/**
 * The retailer URL for a work (§4.7.17): the best ISBN-13 if known, otherwise a
 * "title author" search. Templates use `{isbn13}` or `{query}`; both get the same value.
 */
export async function retailerUrl(
  db: Db,
  config: AffiliateConfig,
  retailer: Retailer,
  work: WorkRow,
): Promise<string | null> {
  if (!config.AFFILIATE_ENABLED || !configured(config, retailer)) return null;
  const edition = await db
    .select({ isbn13: editions.isbn13 })
    .from(editions)
    .where(and(eq(editions.workId, work.id), isNotNull(editions.isbn13)))
    .get();
  const term = encodeURIComponent(
    edition?.isbn13 ?? `${work.title} ${work.authors[0] ?? ""}`.trim(),
  );
  const fill = (template: string) =>
    template.replaceAll("{isbn13}", term).replaceAll("{query}", term);
  switch (retailer) {
    case "indigo":
      return fill(config.AFFILIATE_INDIGO_URL_TEMPLATE ?? "");
    case "kobo":
      return fill(config.AFFILIATE_KOBO_URL_TEMPLATE ?? "");
    case "amazon_ca":
      return `https://www.amazon.ca/s?k=${term}&tag=${encodeURIComponent(config.AFFILIATE_AMAZON_TAG ?? "")}`;
  }
}

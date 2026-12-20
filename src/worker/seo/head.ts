/** Head tags for indexable pages (SPEC.md §7.4), shared by the Worker and the pre-render script. */
import { escapeHtml, jsonLd } from "./escape.ts";

export interface SeoPage {
  title: string;
  description: string;
  /** Absolute canonical URL. */
  canonical: string;
  ogType: "website" | "book" | "profile";
  /** Absolute image URL (large cover), or the default card. */
  image: string | null;
  structured: Record<string, unknown>[];
  /** Pre-escaped HTML for `#root`. */
  summaryHtml: string;
  noindex?: boolean;
}

export function headTags(page: SeoPage, origin: string): string {
  const image = page.image ?? `${origin}/og/default.png`;
  const meta: Array<[string, string, string]> = [
    ["name", "description", page.description],
    ["property", "og:title", page.title],
    ["property", "og:description", page.description],
    ["property", "og:url", page.canonical],
    ["property", "og:type", page.ogType],
    ["property", "og:image", image],
    ["property", "og:site_name", "Shelfdom"],
    ["property", "og:locale", "en_CA"],
    ["name", "twitter:card", "summary_large_image"],
  ];
  if (page.image === null) {
    meta.push(["property", "og:image:width", "1200"], ["property", "og:image:height", "630"]);
  }
  if (page.noindex) meta.push(["name", "robots", "noindex"]);
  return [
    ...meta.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`),
    `<link rel="canonical" href="${escapeHtml(page.canonical)}" />`,
    ...page.structured.map((item) => `<script type="application/ld+json">${jsonLd(item)}</script>`),
  ].join("");
}

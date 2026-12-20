/**
 * Head-tag, JSON-LD and HTML-summary injection for public dynamic pages
 * (SPEC.md §7.1, §7.4). The SPA's `index.html` (pre-rendered landing page) is
 * streamed through `HTMLRewriter`: the landing's own SEO tags are dropped, the
 * page's tags are appended to `<head>`, and `#root` gets a semantic summary that
 * the SPA replaces on mount (no `data-prerendered`, so `main.tsx` uses createRoot).
 */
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

/** Tags in the template that describe the landing page and must not leak onto others. */
const LANDING_TAG_SELECTORS = [
  'meta[name="description"]',
  'meta[name="robots"]',
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'link[rel="canonical"]',
  'script[type="application/ld+json"]',
];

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

/** Rewrite the SPA template for `page`; `status` is the response status (200, 404 or 410). */
export function injectPage(
  template: Response,
  page: SeoPage,
  origin: string,
  status: number,
): Response {
  const rewriter = new HTMLRewriter()
    .on(LANDING_TAG_SELECTORS.join(", "), {
      element: (el) => {
        el.remove();
      },
    })
    .on("title", {
      element: (el) => {
        el.setInnerContent(page.title);
      },
    })
    .on("head", {
      element: (el) => {
        el.append(headTags(page, origin), { html: true });
      },
    })
    .on("#root", {
      element: (el) => {
        el.removeAttribute("data-prerendered");
        el.setInnerContent(page.summaryHtml, { html: true });
      },
    });
  const rewritten = rewriter.transform(template);
  const headers = new Headers(rewritten.headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(rewritten.body, { status, headers });
}

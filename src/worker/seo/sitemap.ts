/**
 * Sitemaps (SPEC.md §7.4): `/sitemap.xml` is an index of `static.xml`,
 * `books-<n>.xml`, `listings-<n>.xml` and `profiles-<n>.xml` (served under
 * `/sitemaps/`), at most 5,000 URLs each, built from D1 and only ever listing
 * what a visitor may see.
 */
import { toIso } from "../../shared/dates.ts";
import { escapeHtml } from "./escape.ts";

export const SITEMAP_PAGE_SIZE = 5000;
export const SITEMAP_KINDS = ["books", "listings", "profiles"] as const;
export type SitemapKind = (typeof SITEMAP_KINDS)[number];

/** Public static pages (pre-rendered, §7.1) plus `/explore`. */
export const STATIC_SITEMAP_PATHS = [
  "/",
  "/explore",
  "/how-it-works",
  "/safety",
  "/about",
  "/terms",
  "/privacy",
  "/guidelines",
  "/contact",
] as const;

interface UrlEntry {
  loc: string;
  lastmod?: number | null;
}

const LISTED = `c.availability = 'available' AND c.visibility <> 'private' AND c.listed_at IS NOT NULL`;

// Works with at least one active listing by an active member, or a ready Tale.
const BOOKS_SQL = `
  SELECT w.id AS id, w.slug AS slug, MAX(COALESCE(l.listed_at, 0), COALESCE(t.generated_at, 0)) AS lastmod
  FROM works w
  LEFT JOIN (
    SELECT c.work_id, MAX(c.listed_at) AS listed_at
    FROM copies c JOIN users u ON u.id = c.owner_id
    WHERE ${LISTED} AND u.status = 'active'
    GROUP BY c.work_id
  ) l ON l.work_id = w.id
  LEFT JOIN tales t ON t.work_id = w.id AND t.status = 'ready'
  WHERE l.work_id IS NOT NULL OR t.work_id IS NOT NULL`;

const LISTINGS_SQL = `
  SELECT c.id AS id, c.listed_at AS lastmod
  FROM copies c JOIN users u ON u.id = c.owner_id
  WHERE ${LISTED} AND u.status = 'active'`;

// Public profiles with a listing or a public shelf (FR-PROF-02).
const PROFILES_SQL = `
  SELECT u.id AS id, u.handle AS handle, u.updated_at AS lastmod
  FROM users u
  WHERE u.status = 'active' AND u.profile_visibility = 'public' AND u.handle IS NOT NULL
    AND (u.shelf_public = 1 OR EXISTS (SELECT 1 FROM copies c WHERE c.owner_id = u.id AND ${LISTED}))`;

const SQL_BY_KIND: Record<SitemapKind, string> = {
  books: BOOKS_SQL,
  listings: LISTINGS_SQL,
  profiles: PROFILES_SQL,
};

function urlset(entries: UrlEntry[]): string {
  const urls = entries.map((entry) => {
    const lastmod = entry.lastmod ? `<lastmod>${toIso(entry.lastmod)}</lastmod>` : "";
    return `<url><loc>${escapeHtml(entry.loc)}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>\n`;
}

async function countOf(db: D1Database, kind: SitemapKind): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM (${SQL_BY_KIND[kind]})`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** `/sitemap.xml`: one entry per file; each kind has at least one (possibly empty) page. */
export async function sitemapIndex(db: D1Database, origin: string): Promise<string> {
  const counts = await Promise.all(SITEMAP_KINDS.map((kind) => countOf(db, kind)));
  const files = ["static.xml"];
  SITEMAP_KINDS.forEach((kind, i) => {
    const pages = Math.max(1, Math.ceil((counts[i] ?? 0) / SITEMAP_PAGE_SIZE));
    for (let page = 1; page <= pages; page++) files.push(`${kind}-${page}.xml`);
  });
  const items = files.map(
    (file) => `<sitemap><loc>${escapeHtml(`${origin}/sitemaps/${file}`)}</loc></sitemap>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items.join("")}</sitemapindex>\n`;
}

export function staticSitemap(origin: string): string {
  return urlset(STATIC_SITEMAP_PATHS.map((path) => ({ loc: `${origin}${path}` })));
}

/** One page of a kind, ordered by ID; `null` when the page number is past the end. */
export async function kindSitemap(
  db: D1Database,
  origin: string,
  kind: SitemapKind,
  page: number,
): Promise<string | null> {
  // shortcut: OFFSET paging re-reads earlier rows; switch to ID keyset bounds past ~50k URLs.
  const { results } = await db
    .prepare(`SELECT * FROM (${SQL_BY_KIND[kind]}) ORDER BY id LIMIT ?1 OFFSET ?2`)
    .bind(SITEMAP_PAGE_SIZE, (page - 1) * SITEMAP_PAGE_SIZE)
    .all<{ id: string; slug?: string; handle?: string; lastmod: number | null }>();
  if (results.length === 0 && page > 1) return null;
  const entries = results.map((row): UrlEntry => {
    const path =
      kind === "books"
        ? `/b/${row.id}/${row.slug}`
        : kind === "listings"
          ? `/l/${row.id}`
          : `/u/${row.handle}`;
    return { loc: `${origin}${path}`, lastmod: row.lastmod || null };
  });
  return urlset(entries);
}

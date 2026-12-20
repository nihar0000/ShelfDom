/**
 * Indexable public pages and sitemaps (SPEC.md §7.1, §7.2, §7.4). `/explore`,
 * `/b`, `/l` and `/u` run the Worker first (`assets.run_worker_first`): the SPA
 * template gets the page's head tags, JSON-LD and an HTML summary. Responses
 * are always the visitor's view (no personal data), so they are cached per URL.
 */
import { and, count, eq, type SQL } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { COPY_CONDITION } from "../../shared/enums.ts";
import { formatCents } from "../../shared/money.ts";
import type { Work } from "../../shared/schemas/books.ts";
import { workIdSchema } from "../../shared/schemas/books.ts";
import { copyIdSchema } from "../../shared/schemas/library.ts";
import type { Listing } from "../../shared/schemas/listings.ts";
import { handleParamSchema } from "../../shared/schemas/safety.ts";
import { createDb, type Db } from "../db/client.ts";
import { copies, users } from "../db/schema.ts";
import { APP_VERSION, type AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { escapeHtml, truncate } from "../seo/escape.ts";
import { injectPage, type SeoPage } from "../seo/inject.ts";
import { bookJsonLd, listingJsonLd, profileJsonLd } from "../seo/jsonld.ts";
import {
  kindSitemap,
  SITEMAP_KINDS,
  type SitemapKind,
  sitemapIndex,
  staticSitemap,
} from "../seo/sitemap.ts";
import { editionsOfWork, getWorkRow, toWorkDto } from "../services/catalog/works-repo.ts";
import {
  getListing,
  IS_LISTING,
  listingRowsForWorks,
  toListings,
} from "../services/marketplace/listings.ts";
import { getPublicProfile } from "../services/public-profile.ts";

type SeoContext = Context<AppEnv>;

const PAGE_CACHE_SECONDS = 300;
const SITEMAP_CACHE_SECONDS = 6 * 60 * 60;
const SUMMARY_LISTINGS = 10;
const VISITOR = { id: null, fsa: null } as const;

const CONDITION_LABEL: Record<(typeof COPY_CONDITION)[number], string> = {
  new: "New",
  like_new: "Like new",
  very_good: "Very good",
  good: "Good",
  acceptable: "Acceptable",
};

const EXPLORE_TITLE = "Books for sale and swap near you · Shelfdom";
const EXPLORE_DESCRIPTION =
  "Browse used books offered by readers near you. Make an offer and meet locally.";
const NOT_FOUND_TITLE = "Page not found · Shelfdom";
const GONE_TITLE = "This book has found a new home · Shelfdom";

function priceLabel(listing: Listing): string {
  return listing.kind === "for_sale" && listing.priceCents !== null
    ? formatCents(listing.priceCents, "Free")
    : "Open to offers";
}

function byline(work: Work): string {
  return work.authors.length > 0 ? ` by ${work.authors.join(", ")}` : "";
}

function listingItemHtml(listing: Listing): string {
  return `<li><a href="/l/${escapeHtml(listing.copyId)}">${escapeHtml(listing.work.title)}</a>${escapeHtml(
    `${byline(listing.work)} · ${CONDITION_LABEL[listing.condition]} · ${priceLabel(listing)} · ${listing.areaLabel}`,
  )}</li>`;
}

function listingsHtml(heading: string, listings: Listing[]): string {
  if (listings.length === 0) return "";
  return `<h2>${escapeHtml(heading)}</h2><ul>${listings.map(listingItemHtml).join("")}</ul>`;
}

/** The SPA template (pre-rendered `index.html`) from the static assets. */
async function fetchTemplate(c: SeoContext): Promise<Response> {
  const template = await c.env.ASSETS.fetch(new Request(new URL("/index.html", c.req.url)));
  if (!template.ok) throw new Error(`SPA template unavailable (${template.status})`);
  return template;
}

/**
 * Serve from the Cache API keyed by URL and `variant`, or build, cache and
 * return it. Pages use the template's ETag as the variant, so a cached page
 * never points at script hashes from another build.
 */
async function cached(
  c: SeoContext,
  seconds: number,
  browserSeconds: number,
  build: () => Promise<Response>,
  variant: string = APP_VERSION,
): Promise<Response> {
  const key = new URL(c.req.url);
  key.searchParams.set("__v", variant);
  const cache = caches.default;
  const hit = await cache.match(key.toString());
  if (hit) return new Response(hit.body, hit);
  const fresh = await build();
  const stored = new Response(fresh.body, fresh);
  stored.headers.set("Cache-Control", `public, max-age=${seconds}`);
  c.executionCtx.waitUntil(cache.put(key.toString(), stored.clone()));
  const response = new Response(stored.body, stored);
  response.headers.set("Cache-Control", `public, max-age=${browserSeconds}`);
  return response;
}

function missingPage(c: SeoContext, status: 404 | 410): SeoPage {
  const gone = status === 410;
  return {
    title: gone ? GONE_TITLE : NOT_FOUND_TITLE,
    description: gone
      ? "This listing is no longer available. Browse other books near you on Shelfdom."
      : "We couldn't find that page on Shelfdom.",
    canonical: `${c.get("config").APP_ORIGIN}${new URL(c.req.url).pathname}`,
    ogType: "website",
    image: null,
    structured: [],
    summaryHtml: `<h1>${escapeHtml(gone ? "This book has found a new home." : "Page not found")}</h1>`,
    noindex: true,
  };
}

/** Render `build()`'s page, or the 404/410 page for the matching errors. */
async function pageOr404(
  c: SeoContext,
  build: () => Promise<SeoPage | Response>,
): Promise<Response> {
  const template = await fetchTemplate(c);
  const origin = c.get("config").APP_ORIGIN;
  let streamed = false;
  const inject = (page: SeoPage, status: number) => {
    streamed = true;
    return injectPage(template, page, origin, status);
  };
  const response = await cached(
    c,
    PAGE_CACHE_SECONDS,
    60,
    async () => {
      try {
        const page = await build();
        return page instanceof Response ? page : inject(page, 200);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        if (error.code === "LISTING_GONE") return inject(missingPage(c, 410), 410);
        if (error.status === 404) return inject(missingPage(c, 404), 404);
        throw error;
      }
    },
    template.headers.get("ETag") ?? APP_VERSION,
  );
  // On a cache hit (or a redirect) the template wasn't used; release its body.
  if (!streamed) await template.body?.cancel();
  return response;
}

async function activeListingCount(db: Db, where: SQL): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(copies)
    .innerJoin(users, eq(users.id, copies.ownerId))
    .where(and(where, IS_LISTING, eq(users.status, "active")))
    .get();
  return row?.n ?? 0;
}

async function bookPage(c: SeoContext, workId: string, slug: string | undefined) {
  const parsed = workIdSchema.safeParse(workId);
  if (!parsed.success) throw new AppError("NOT_FOUND");
  const db = createDb(c.env.DB);
  const config = c.get("config");
  const row = await getWorkRow(db, parsed.data);
  if (!row) throw new AppError("WORK_NOT_FOUND");
  const origin = config.APP_ORIGIN;
  const path = `/b/${row.id}/${row.slug}`;
  if (slug !== row.slug) return c.redirect(path, 301);

  const work = toWorkDto(config, row);
  const [listingCount, editionRows, listingRows] = await Promise.all([
    activeListingCount(db, eq(copies.workId, row.id)),
    editionsOfWork(db, row.id, 2),
    listingRowsForWorks(db, [row.id]),
  ]);
  const listings = await toListings(db, config, listingRows.slice(0, SUMMARY_LISTINGS), VISITOR);
  const url = `${origin}${path}`;
  const isbn = editionRows.length === 1 ? (editionRows[0]?.isbn13 ?? null) : null;
  const description =
    listingCount > 0
      ? `${listingCount} ${listingCount === 1 ? "copy" : "copies"} offered by readers in Canada. Read the tale behind ${work.title} on Shelfdom.`
      : `Find ${work.title}${byline(work)} on Shelfdom and get notified when a copy appears near you.`;
  const about = work.description ? `<p>${escapeHtml(truncate(work.description, 500))}</p>` : "";
  return {
    title: `${work.title}${byline(work)} · Shelfdom`,
    description: truncate(description, 155),
    canonical: url,
    ogType: "book",
    image: work.cover?.large ?? null,
    structured: bookJsonLd(origin, work, url, isbn),
    summaryHtml: `<main><h1>${escapeHtml(work.title)}</h1>${
      work.authors.length > 0 ? `<p>${escapeHtml(work.authors.join(", "))}</p>` : ""
    }${about}${listingsHtml("Copies offered by readers", listings)}</main>`,
  } satisfies SeoPage;
}

async function listingPage(c: SeoContext, copyId: string): Promise<SeoPage> {
  if (!copyIdSchema.safeParse(copyId).success) throw new AppError("NOT_FOUND");
  const db = createDb(c.env.DB);
  const config = c.get("config");
  const listing = await getListing(db, config, VISITOR, copyId, c.get("clock")());
  const { work } = listing;
  const url = `${config.APP_ORIGIN}/l/${listing.copyId}`;
  const condition = CONDITION_LABEL[listing.condition];
  const notes = listing.sellerNotes ? `<p>${escapeHtml(listing.sellerNotes)}</p>` : "";
  return {
    title: `${work.title}, ${condition} · ${priceLabel(listing)} · Shelfdom`,
    description: truncate(
      `${work.title}${byline(work)}, offered by @${listing.seller.handle} in the ${listing.areaLabel}. Make an offer on Shelfdom.`,
      155,
    ),
    canonical: url,
    ogType: "book",
    image: work.cover?.large ?? null,
    structured: listingJsonLd(listing, url),
    summaryHtml: `<main><h1>${escapeHtml(work.title)}</h1>${
      work.authors.length > 0 ? `<p>${escapeHtml(work.authors.join(", "))}</p>` : ""
    }<p>${escapeHtml(`${condition} · ${priceLabel(listing)} · ${listing.areaLabel}`)}</p>${notes}${listingsHtml(
      `More from @${listing.seller.handle}`,
      listing.otherListings,
    )}</main>`,
  };
}

async function profilePage(c: SeoContext, rawHandle: string): Promise<SeoPage> {
  const parsed = handleParamSchema.safeParse({ handle: rawHandle });
  if (!parsed.success) throw new AppError("NOT_FOUND");
  const db = createDb(c.env.DB);
  const config = c.get("config");
  // Visitor view: members-only and hidden profiles are 404 here (FR-PROF-02).
  const profile = await getPublicProfile(db, config, parsed.data.handle, null, c.get("clock")());
  const { user } = profile;
  const listingCount = await activeListingCount(db, eq(copies.ownerId, user.id));
  const url = `${config.APP_ORIGIN}/u/${user.handle}`;
  const bio = profile.bio ? `<p>${escapeHtml(profile.bio)}</p>` : "";
  return {
    title: `${user.displayName} (@${user.handle}) · Shelfdom`,
    description: truncate(
      `${user.displayName}'s shelf on Shelfdom: ${listingCount} ${listingCount === 1 ? "book" : "books"} on offer.`,
      155,
    ),
    canonical: url,
    ogType: "profile",
    image: null,
    structured: profileJsonLd(user, url),
    summaryHtml: `<main><h1>${escapeHtml(`${user.displayName} (@${user.handle})`)}</h1>${bio}${listingsHtml(
      "Books on offer",
      profile.listings.slice(0, SUMMARY_LISTINGS),
    )}</main>`,
  };
}

function explorePage(c: SeoContext): SeoPage {
  return {
    title: EXPLORE_TITLE,
    description: EXPLORE_DESCRIPTION,
    canonical: `${c.get("config").APP_ORIGIN}/explore`,
    ogType: "website",
    image: null,
    structured: [],
    summaryHtml: `<main><h1>Books for sale and swap near you</h1><p>${escapeHtml(EXPLORE_DESCRIPTION)}</p></main>`,
  };
}

function xml(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}

export const seoRoutes = new Hono<AppEnv>()
  .get("/explore", (c) => pageOr404(c, async () => explorePage(c)))
  .get("/b/:workId/:slug?", (c) =>
    pageOr404(c, () => bookPage(c, c.req.param("workId"), c.req.param("slug"))),
  )
  .get("/l/:copyId", (c) => pageOr404(c, () => listingPage(c, c.req.param("copyId"))))
  .get("/u/:handle", (c) => pageOr404(c, () => profilePage(c, c.req.param("handle"))))
  .get("/sitemap.xml", (c) =>
    cached(c, SITEMAP_CACHE_SECONDS, SITEMAP_CACHE_SECONDS, async () =>
      xml(await sitemapIndex(c.env.DB, c.get("config").APP_ORIGIN)),
    ),
  )
  .get("/sitemaps/:file", (c) => {
    const file = c.req.param("file");
    const origin = c.get("config").APP_ORIGIN;
    if (file === "static.xml") {
      return cached(c, SITEMAP_CACHE_SECONDS, SITEMAP_CACHE_SECONDS, async () =>
        xml(staticSitemap(origin)),
      );
    }
    const match = /^([a-z]+)-([1-9]\d{0,5})\.xml$/.exec(file);
    const kind = match?.[1] as SitemapKind | undefined;
    if (!match || !kind || !SITEMAP_KINDS.includes(kind)) throw new AppError("NOT_FOUND");
    return cached(c, SITEMAP_CACHE_SECONDS, SITEMAP_CACHE_SECONDS, async () => {
      const body = await kindSitemap(c.env.DB, origin, kind, Number(match[2]));
      if (body === null) throw new AppError("NOT_FOUND");
      return xml(body);
    });
  });

/**
 * SEO injection and sitemaps (SPEC.md §7.4, §8.2 "SEO"). The SPA template is a
 * stand-in for the pre-rendered `index.html`, carrying the landing page's own
 * tags so the tests prove they are replaced.
 */
import { describe, expect, it } from "vitest";
import { tales } from "../../src/worker/db/schema.ts";
import { seedWork } from "./catalog-fakes.ts";
import { db, seedUser, T0, testApp, testClock } from "./helpers.ts";
import { seedCopy } from "./marketplace-helpers.ts";

const TEMPLATE = `<!doctype html><html lang="en-CA"><head><title>Shelfdom · Scan your shelf.</title>
<meta name="description" content="Landing description" />
<meta property="og:title" content="Landing" /><meta property="og:type" content="website" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="canonical" href="http://localhost:5173/" />
<script type="application/ld+json">{"@type":"Organization"}</script>
<script type="module" src="/assets/main-abc.js"></script></head>
<body><div id="root" data-prerendered="/"><main>Landing markup</main></div></body></html>`;

const ASSETS = {
  fetch: async () => new Response(TEMPLATE, { headers: { "Content-Type": "text/html" } }),
} as unknown as Fetcher;

const call = testApp(testClock(), { ASSETS });

async function page(path: string) {
  const res = await call(path);
  return { res, html: await res.text() };
}

function meta(html: string, key: string): string | undefined {
  const match = new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`).exec(html);
  return match?.[1];
}

function jsonLdBlocks(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1] ?? "null") as Record<string, unknown>,
  );
}

async function seller(overrides: Parameters<typeof seedUser>[1] = {}) {
  return seedUser("member", { profileVisibility: "public", ...overrides });
}

describe("§7.4 /b/:workId/:slug", () => {
  it("SEO injects the book title, description, canonical, OG and Book JSON-LD", async () => {
    const workId = await seedWork("The Wandering Quill", "Ada Penfold");
    const owner = await seller();
    const copy = await seedCopy(owner, workId);

    const { res, html } = await page(`/b/${workId}/the-wandering-quill`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(res.headers.get("content-security-policy")).toBeTruthy();
    expect(html).toContain("<title>The Wandering Quill by Ada Penfold · Shelfdom</title>");
    expect(meta(html, "description")).toBe(
      "1 copy offered by readers in Canada. Read the tale behind The Wandering Quill on Shelfdom.",
    );
    expect(html).toContain(
      `<link rel="canonical" href="http://localhost:5173/b/${workId}/the-wandering-quill" />`,
    );
    expect(meta(html, "og:type")).toBe("book");
    expect(meta(html, "og:image")).toBe("http://localhost:5173/og/default.png");
    // The landing page's own tags are gone, and the SPA will client-render.
    expect(html).not.toContain("Landing description");
    expect(html).not.toContain("Landing markup");
    expect(html).not.toContain("data-prerendered");
    expect(html).toContain('<script type="module" src="/assets/main-abc.js"></script>');

    const [book, crumbs] = jsonLdBlocks(html);
    expect(book).toMatchObject({
      "@type": "Book",
      name: "The Wandering Quill",
      author: [{ "@type": "Person", name: "Ada Penfold" }],
    });
    expect(crumbs).toMatchObject({ "@type": "BreadcrumbList" });
    expect(html).toContain(`<h1>The Wandering Quill</h1>`);
    expect(html).toContain(`<a href="/l/${copy.id}">The Wandering Quill</a>`);
  });

  it("SEO uses the no-listing description and canonicalizes a missing slug with a 301", async () => {
    const workId = await seedWork("Quiet Lanterns", "Bo Reed");
    const redirect = await call(`/b/${workId}`);
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get("location")).toBe(`/b/${workId}/quiet-lanterns`);

    const { html } = await page(`/b/${workId}/quiet-lanterns`);
    expect(meta(html, "description")).toBe(
      "Find Quiet Lanterns by Bo Reed on Shelfdom and get notified when a copy appears near you.",
    );
  });

  it("SEO returns 404 with noindex for an unknown book", async () => {
    const { res, html } = await page("/b/wrk_01JZZZZZZZZZZZZZZZZZZZZZZZ/nothing");
    expect(res.status).toBe(404);
    expect(meta(html, "robots")).toBe("noindex");
  });
});

describe("§7.4 /l/:copyId", () => {
  it("SEO injects listing tags and a Product + Book JSON-LD with a CAD offer", async () => {
    const workId = await seedWork("Salt and Vellum", "Cora Lind");
    const owner = await seller({ displayName: "Marg" });
    const copy = await seedCopy(owner, workId, {
      askingPriceCents: 1250,
      sellerNotes: `Lovely copy </script><script>alert("x")</script>`,
    });

    const { res, html } = await page(`/l/${copy.id}`);
    expect(res.status).toBe(200);
    expect(html).toContain("<title>Salt and Vellum, Good · $12.50 · Shelfdom</title>");
    expect(meta(html, "description")).toContain(`offered by @${owner.handle} in the`);
    const [item] = jsonLdBlocks(html);
    expect(item).toMatchObject({
      "@type": ["Product", "Book"],
      offers: {
        "@type": "Offer",
        price: "12.50",
        priceCurrency: "CAD",
        availability: "https://schema.org/InStock",
        itemCondition: "https://schema.org/UsedCondition",
      },
    });
    // Member text is escaped in the summary; no injected script survives.
    expect(html).not.toContain(`<script>alert`);
    expect(html).toContain("&lt;/script&gt;&lt;script&gt;alert(&quot;x&quot;)");
  });

  it("SEO omits offers for open-to-offers listings", async () => {
    const workId = await seedWork("Open Doors", "Dee Fox");
    const copy = await seedCopy(await seller(), workId, {
      visibility: "open_to_offers",
      askingPriceCents: null,
    });
    const { html } = await page(`/l/${copy.id}`);
    expect(html).toContain("<title>Open Doors, Good · Open to offers · Shelfdom</title>");
    expect(jsonLdBlocks(html)[0]).not.toHaveProperty("offers");
  });

  it("SEO returns 410 with noindex for a listing that is gone", async () => {
    const workId = await seedWork("Gone Away", "Eli Moss");
    const copy = await seedCopy(await seller(), workId, { availability: "sold" });
    const { res, html } = await page(`/l/${copy.id}`);
    expect(res.status).toBe(410);
    expect(meta(html, "robots")).toBe("noindex");
  });
});

describe("§7.4 /u/:handle", () => {
  it("SEO injects a ProfilePage for a public profile", async () => {
    const owner = await seller({ displayName: "Fern Vale" });
    await seedCopy(owner, await seedWork("Ferns", "Gil Hart"));
    const { res, html } = await page(`/u/${owner.handle}`);
    expect(res.status).toBe(200);
    expect(html).toContain(`<title>Fern Vale (@${owner.handle}) · Shelfdom</title>`);
    expect(meta(html, "description")).toBe("Fern Vale&#39;s shelf on Shelfdom: 1 book on offer.");
    expect(meta(html, "og:type")).toBe("profile");
    expect(jsonLdBlocks(html)[0]).toMatchObject({
      "@type": "ProfilePage",
      mainEntity: { "@type": "Person", name: "Fern Vale" },
    });
  });

  it("SEO returns 404 with noindex for members-only and hidden profiles", async () => {
    for (const profileVisibility of ["members", "hidden"] as const) {
      const owner = await seller({ profileVisibility });
      const { res, html } = await page(`/u/${owner.handle}`);
      expect(res.status, profileVisibility).toBe(404);
      expect(meta(html, "robots")).toBe("noindex");
      expect(html).not.toContain(owner.displayName ?? "never");
    }
  });
});

describe("§7.4 /explore and sitemaps", () => {
  it("SEO injects the explore title and description", async () => {
    const { res, html } = await page("/explore");
    expect(res.status).toBe(200);
    expect(html).toContain("<title>Books for sale and swap near you · Shelfdom</title>");
    expect(html).toContain('<link rel="canonical" href="http://localhost:5173/explore" />');
  });

  it("SEO sitemap index and files list only what visitors may see", async () => {
    const listedWork = await seedWork("Mapped Book", "Hal Ives");
    const taleWork = await seedWork("Told Tale", "Ira Jay");
    const privateWork = await seedWork("Private Book", "Jo Kay");
    const shown = await seller();
    const membersOnly = await seller({ profileVisibility: "members" });
    const listing = await seedCopy(shown, listedWork);
    const hiddenOwnersListing = await seedCopy(membersOnly, listedWork);
    const privateCopy = await seedCopy(shown, privateWork, { visibility: "private" });
    await db.insert(tales).values({
      workId: taleWork,
      status: "ready",
      generatedAt: T0,
      createdAt: T0,
      updatedAt: T0,
    } as typeof tales.$inferInsert);

    const index = await page("/sitemap.xml");
    expect(index.res.status).toBe(200);
    expect(index.res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    for (const file of ["static.xml", "books-1.xml", "listings-1.xml", "profiles-1.xml"]) {
      expect(index.html).toContain(`<loc>http://localhost:5173/sitemaps/${file}</loc>`);
    }

    const statics = await page("/sitemaps/static.xml");
    expect(statics.html).toContain("<loc>http://localhost:5173/explore</loc>");

    const books = (await page("/sitemaps/books-1.xml")).html;
    expect(books).toContain(`/b/${listedWork}/mapped-book</loc>`);
    expect(books).toContain(`/b/${taleWork}/told-tale</loc>`);
    expect(books).not.toContain(privateWork);

    const listings = (await page("/sitemaps/listings-1.xml")).html;
    expect(listings).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset /);
    expect(listings).toContain(`/l/${listing.id}</loc><lastmod>`);
    expect(listings).toContain(`/l/${hiddenOwnersListing.id}</loc>`);
    expect(listings).not.toContain(privateCopy.id);

    const profiles = (await page("/sitemaps/profiles-1.xml")).html;
    expect(profiles).toContain(`/u/${shown.handle}</loc>`);
    expect(profiles).not.toContain(`/u/${membersOnly.handle}<`);

    expect((await call("/sitemaps/listings-999.xml")).status).toBe(404);
    expect((await call("/sitemaps/secrets-1.xml")).status).toBe(404);
  });
});

describe("§7.2 SEO page cache", () => {
  it("SEO a new build (template ETag) never serves pages that point at old script hashes", async () => {
    let build = "one";
    const assets = {
      fetch: async () =>
        new Response(TEMPLATE.replace("main-abc.js", `main-${build}.js`), {
          headers: { "Content-Type": "text/html", ETag: `"${build}"` },
        }),
    } as unknown as Fetcher;
    const callBuild = testApp(testClock(), { ASSETS: assets });
    const workId = await seedWork("Cache Keys", "Kit Lane");
    const first = await (await callBuild(`/b/${workId}/cache-keys`)).text();
    expect(first).toContain("/assets/main-one.js");
    build = "two";
    const second = await (await callBuild(`/b/${workId}/cache-keys`)).text();
    expect(second).toContain("/assets/main-two.js");
  });
});

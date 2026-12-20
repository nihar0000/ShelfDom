/**
 * E2E-10 (SPEC.md §8.3): public pages as a visitor. Landing and the static
 * pages are pre-rendered and hydrate cleanly; explore works with a postal code;
 * book and listing pages carry §7.4 meta tags and JSON-LD in the HTML the
 * Worker serves; unknown pages are 404 and gone listings 410, both noindex.
 */
import { expect, type Page, test } from "@playwright/test";
import { SHELF } from "./fake-upstream/catalog.ts";
import { addCopy, newMember, workIdFor } from "./member.ts";

const STATIC_PAGES = [
  ["/how-it-works", "How Shelfdom works"],
  ["/safety", "Meetup safety guide"],
  ["/about", "About Shelfdom"],
  ["/terms", "Terms of Service"],
  ["/privacy", "Privacy Policy"],
  ["/guidelines", "Community guidelines"],
  ["/contact", "Contact us"],
] as const;

/** A different shelf book per browser, so parallel projects don't share listings. */
const BOOK_INDEX = { chromium: 8, firefox: 9, webkit: 10 } as const;

function meta(html: string, key: string): string | undefined {
  return new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`).exec(html)?.[1];
}

function jsonLd(html: string): Array<Record<string, unknown>> {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (match) => JSON.parse(match[1] ?? "null") as Record<string, unknown>,
  );
}

/** Collect console errors (hydration mismatches, CSP violations) while a test runs. */
function consoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test.describe("E2E-10 public pages @public", () => {
  test("E2E-10 landing and static pages are pre-rendered, titled and hydrate without errors", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const errors = consoleErrors(page);
    const landing = await request.get("/");
    const landingHtml = await landing.text();
    expect(landingHtml).toContain("<title>Shelfdom · Scan your shelf. Trade books nearby.</title>");
    expect(jsonLd(landingHtml).map((item) => item["@type"])).toEqual(["Organization", "WebSite"]);

    for (const [path, heading] of STATIC_PAGES) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      const html = await res.text();
      expect(html, path).toContain(`<title>${heading} · Shelfdom</title>`);
      expect(html, path).toContain(`data-prerendered="${path}"`);
      expect(meta(html, "description"), path).toBeTruthy();
      expect(html, path).toMatch(new RegExp(`<link rel="canonical" href="https?://[^"]+${path}"`));
      expect(html, path).toMatch(new RegExp(`<h1[^>]*>${heading}</h1>`));

      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page).toHaveTitle(`${heading} · Shelfdom`);
    }
    // Client navigation between pre-rendered pages works after hydration.
    await page.getByRole("contentinfo").getByRole("link", { name: "Safety" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Meetup safety guide" }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("E2E-10 robots.txt and the sitemap are reachable", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /settings");
    expect(robots).toMatch(/Sitemap: https?:\/\/[^\s]+\/sitemap\.xml/);
    const index = await request.get("/sitemap.xml");
    expect(index.status()).toBe(200);
    expect(await index.text()).toContain("/sitemaps/static.xml</loc>");
    expect(await (await request.get("/sitemaps/static.xml")).text()).toContain("/terms</loc>");
  });

  test("E2E-10 visitor explores by postal code, opens a book and a listing with SEO tags", async ({
    browser,
    browserName,
    request,
  }) => {
    test.setTimeout(90_000);
    const book = SHELF[
      BOOK_INDEX[browserName as keyof typeof BOOK_INDEX]
    ] as (typeof SHELF)[number];
    const seller = await newMember(browser, browserName, "Sam Seller");
    const workId = await workIdFor(seller, book.isbn);
    const copyId = await addCopy(seller, workId, "for_sale");

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto("/explore");
    await visitor.getByLabel(/Postal code/).fill("M5V 2T6");
    await visitor.getByRole("button", { name: "Show books" }).click();
    await expect(visitor.getByRole("link", { name: new RegExp(book.title) }).first()).toBeVisible();

    // Book page: the Worker serves §7.4 tags; the SPA then renders the page.
    const bookRes = await request.get(`/b/${workId}`, { maxRedirects: 0 });
    expect(bookRes.status()).toBe(301);
    const bookPath = bookRes.headers().location ?? "";
    expect(bookPath).toMatch(new RegExp(`^/b/${workId}/[a-z0-9-]+$`));
    const bookHtml = await (await request.get(bookPath)).text();
    expect(bookHtml).toContain(
      `<title>${book.title} by ${book.work.author_name[0]} · Shelfdom</title>`,
    );
    expect(meta(bookHtml, "og:type")).toBe("book");
    expect(jsonLd(bookHtml)[0]).toMatchObject({ "@type": "Book", name: book.title });
    await visitor.goto(bookPath);
    await expect(visitor.getByRole("heading", { level: 1, name: book.title })).toBeVisible();

    // Listing page: Product + Book with a CAD offer.
    const listingRes = await request.get(`/l/${copyId}`);
    expect(listingRes.status()).toBe(200);
    const listingHtml = await listingRes.text();
    expect(listingHtml).toContain(`<title>${book.title}, Very good · $12.50 · Shelfdom</title>`);
    expect(jsonLd(listingHtml)[0]).toMatchObject({
      "@type": ["Product", "Book"],
      offers: { price: "12.50", priceCurrency: "CAD" },
    });
    await visitor.goto(`/l/${copyId}`);
    await expect(visitor.getByRole("heading", { level: 1, name: book.title })).toBeVisible();
    await seller.page.context().close();
    await visitor.context().close();
  });

  test("E2E-10 unknown pages are 404 and removed listings 410, both noindex", async ({
    browser,
    browserName,
    request,
  }) => {
    test.setTimeout(90_000);
    const missing = await request.get("/l/cpy_01JZZZZZZZZZZZZZZZZZZZZZZZ");
    expect(missing.status()).toBe(404);
    expect(meta(await missing.text(), "robots")).toBe("noindex");

    const seller = await newMember(browser, browserName, "Gwen Gone");
    const book = SHELF[
      BOOK_INDEX[browserName as keyof typeof BOOK_INDEX]
    ] as (typeof SHELF)[number];
    const copyId = await addCopy(seller, await workIdFor(seller, book.isbn), "for_sale");
    const removed = await seller.page.request.delete(`/api/v1/library/${copyId}`, {
      headers: seller.headers,
    });
    expect(removed.ok()).toBe(true);
    const gone = await request.get(`/l/${copyId}`);
    expect(gone.status()).toBe(410);
    expect(meta(await gone.text(), "robots")).toBe("noindex");

    const page = await (await browser.newContext()).newPage();
    await page.goto(`/l/${copyId}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "This book has found a new home." }),
    ).toBeVisible();
    await page.goto("/no/such/page");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await seller.page.context().close();
    await page.context().close();
  });
});

test.describe("FR-PWA installable and offline @pwa", () => {
  test.use({ serviceWorkers: "allow" });

  test("FR-PWA-01 FR-PWA-02 manifest, service worker control and offline pages", async ({
    page,
    browserName,
    context,
    request,
  }) => {
    // Playwright supports service workers fully only in Chromium.
    test.skip(browserName !== "chromium", "service workers are exercised on Chromium");
    const manifest = (await (await request.get("/manifest.webmanifest")).json()) as Record<
      string,
      unknown
    >;
    expect(manifest).toMatchObject({
      name: "Shelfdom",
      start_url: "/home?source=pwa",
      display: "standalone",
      background_color: "#F6EFDF",
      theme_color: "#7B1E2B",
      categories: ["books", "shopping", "social"],
    });

    await page.goto("/terms");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    // A pre-rendered page comes from the precache.
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
    // An API-backed screen gets the app shell and shows the offline state.
    await page.goto("/explore?fsa=M5V");
    await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
    await context.setOffline(false);
  });
});

/**
 * M1 smoke test (SPEC.md §9 M1 acceptance criteria 1, 3, 4, 5; §6.5; §5.8; PERF-03).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { EXPECTED_CSP_LOCAL } from "../fixtures/headers.ts";

const STATIC_HEADERS: Record<string, string> = {
  // Local preview: the http://localhost policy (§6.5).
  "content-security-policy": EXPECTED_CSP_LOCAL,
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy":
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  "cross-origin-opener-policy": "same-origin",
  "x-frame-options": "DENY",
};

/** Collect console errors and CSP violations for the page's lifetime. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/**
 * Record `data-theme` at the moment <body> is created, which is before the first
 * paint. The stylesheet is render-blocking, so once `data-theme` is right at that
 * point the first painted frame uses the right colours. (Computed styles at this
 * instant aren't reliable: Firefox may not have applied the stylesheet yet.)
 */
async function recordThemeAtFirstPaint(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const record = (): boolean => {
      if (!document.body) return false;
      const root = document.documentElement;
      (window as unknown as { __firstPaintTheme: unknown }).__firstPaintTheme =
        root.getAttribute("data-theme");
      return true;
    };
    if (!record()) {
      const observer = new MutationObserver(() => {
        if (record()) observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    }
  });
}

const firstPaintTheme = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __firstPaintTheme: string | null }).__firstPaintTheme,
  );

const pageBackground = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

test.describe("§9 M1 landing page", () => {
  test("§2.1 the pre-rendered landing page loads and hydrates without errors", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/");
    await expect(page).toHaveTitle("Shelfdom · Scan your shelf. Trade books nearby.");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Scan your shelf. Trade books nearby.",
    );
    await expect(page.locator("html")).toHaveAttribute("lang", "en-CA");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /Photograph your bookshelf/,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    // Hydrated: the theme switcher reacts to input.
    await page.getByText("Candlelight (dark)").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(errors).toEqual([]);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`A11Y-01 axe finds no serious or critical violations on / (${theme})`, async ({
      page,
    }) => {
      await page.addInitScript((value) => window.localStorage.setItem("sd_theme", value), theme);
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(
        blocking,
        JSON.stringify(
          blocking.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
          null,
          2,
        ),
      ).toEqual([]);
    });
  }

  test("A11Y-04 the skip link is the first focusable element and jumps to main", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit on iOS doesn't move focus with Tab");
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("PERF-03 the landing page downloads at most 160 KB of fonts", async ({ page }) => {
    let fontBytes = 0;
    page.on("response", async (response) => {
      if (response.url().endsWith(".woff2")) fontBytes += (await response.body()).length;
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(fontBytes).toBeGreaterThan(0);
    expect(fontBytes).toBeLessThanOrEqual(160 * 1024);
  });
});

test.describe("§5.2 theme without a flash", () => {
  test("§5.2 a saved dark choice is applied before first paint after switching", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByText("Candlelight (dark)").click();
    await recordThemeAtFirstPaint(page);
    await page.reload();
    expect(await firstPaintTheme(page)).toBe("dark");
    expect(await pageBackground(page)).toBe("rgb(11, 9, 7)");
  });

  test("§5.2 a saved light choice wins over a dark device setting", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await page.getByText("Parchment (light)").click();
    await recordThemeAtFirstPaint(page);
    await page.reload();
    expect(await firstPaintTheme(page)).toBe("light");
    expect(await pageBackground(page)).toBe("rgb(246, 239, 223)");
  });

  test("§5.2 a first visit opens in Candlelight even on a light device", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await recordThemeAtFirstPaint(page);
    await page.goto("/");
    expect(await firstPaintTheme(page)).toBe("dark");
    expect(await pageBackground(page)).toBe("rgb(11, 9, 7)");
    await expect(page.locator("html")).toHaveAttribute("data-theme-choice", "dark");
  });

  test("§5.2 system follows the device colour scheme from the first paint", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await page.getByText("Match my device").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme-choice", "system");
    await recordThemeAtFirstPaint(page);
    await page.reload();
    expect(await firstPaintTheme(page)).toBe("light");
    expect(await pageBackground(page)).toBe("rgb(246, 239, 223)");
  });
});

test.describe("§6.5 security headers", () => {
  test("§6.5 / carries exactly the static security headers", async ({ request }) => {
    const response = await request.get("/");
    const headers = response.headers();
    for (const [name, value] of Object.entries(STATIC_HEADERS))
      expect(headers[name], name).toBe(value);
    expect(headers["cache-control"]).toBe("public, max-age=0, must-revalidate");
  });

  test("§6.5 /api/health carries the headers plus Cross-Origin-Resource-Policy", async ({
    request,
  }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", checks: { db: "ok" } });
    const headers = response.headers();
    for (const [name, value] of Object.entries(STATIC_HEADERS))
      expect(headers[name], name).toBe(value);
    expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(headers["x-request-id"]).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  test("§7.2 hashed assets are cached for a year", async ({ page, request }) => {
    await page.goto("/");
    const script = await page.locator('script[type="module"]').getAttribute("src");
    expect(script).toMatch(/^\/assets\//);
    const response = await request.get(script ?? "");
    expect(response.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  });
});

test.describe("§4.6 and §2.1 not found", () => {
  test("§4.6 an unknown API route returns the 404 error format with X-Request-Id", async ({
    request,
  }) => {
    const response = await request.get("/api/v1/nothing-here");
    expect(response.status()).toBe(404);
    const requestId = response.headers()["x-request-id"];
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "We couldn't find that.", requestId },
    });
  });

  test("§2.1 an unknown page renders the 404 page", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/no/such/page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "This page has wandered off the shelf",
    );
    await expect(page).toHaveTitle("Page not found · Shelfdom");
    await page.getByRole("link", { name: "Back to the front page" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Scan your shelf. Trade books nearby.",
    );
    expect(errors).toEqual([]);
  });
});

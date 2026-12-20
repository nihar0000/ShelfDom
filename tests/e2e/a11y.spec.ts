/**
 * E2E-11 accessibility sweep (SPEC.md §8.3, §5.8 A11Y-01): every route a
 * visitor, member or admin can reach, in both themes, has no serious or
 * critical axe violations (WCAG 2.1 A and AA rules).
 * Detail routes that need a whole trade, offer, conversation, scan or report
 * first (`/offers/:id`, `/trades/:id`, `/messages/:id`, `/scan/:id`,
 * `/admin/reports/:id`, `/admin/users/:id`) are scanned inside the journeys
 * that create them (E2E-02, E2E-04, E2E-08).
 * @a11y
 */
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { SHELF } from "./fake-upstream/catalog.ts";
import { addCopy, newMember, workIdFor } from "./member.ts";

const PUBLIC = [
  "/",
  "/how-it-works",
  "/safety",
  "/about",
  "/terms",
  "/privacy",
  "/guidelines",
  "/contact",
  "/offline",
  "/explore",
  "/login",
  "/auth/error",
  "/no-such-page",
];

const MEMBER = [
  "/home",
  "/library",
  "/scan",
  "/scans",
  "/add",
  "/check",
  "/wanted",
  "/offers",
  "/crest",
  "/loans",
  "/messages",
  "/saved",
  "/notifications",
  "/settings",
  "/settings/notifications",
  "/settings/privacy",
  "/settings/profile",
  "/settings/location",
  "/settings/data",
  "/settings/security",
];

const ADMIN = ["/admin", "/admin/reports"];

type Theme = "light" | "dark";

async function applyTheme(page: Page, theme: Theme) {
  await page.addInitScript((value) => window.localStorage.setItem("sd_theme", value), theme);
}

/** The serious and critical violations on `path`, as readable strings. */
async function scan(page: Page, path: string, theme: Theme): Promise<string[]> {
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  // The page has settled once its single h1 shows and nothing is loading.
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.getByRole("status", { name: /loading/i })).toHaveCount(0);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${path} [${theme}] ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

async function themedMember(
  browser: Browser,
  browserName: string,
  theme: Theme,
  name: string,
  email?: string,
) {
  const member = await newMember(browser, browserName, name, email);
  await applyTheme(member.page, theme);
  return member;
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`E2E-11 accessibility sweep (${theme}) @a11y`, () => {
    test.beforeEach(({ browserName }) => {
      // shortcut: axe crashes Playwright's Firefox page process (see member.ts);
      // swept on Chromium and WebKit. Retry on the next Playwright upgrade.
      test.skip(browserName === "firefox", "axe crashes Firefox under Playwright");
    });

    test(`E2E-11 public pages have no serious or critical violations (${theme})`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await applyTheme(page, theme);
      const found: string[] = [];
      for (const path of PUBLIC) found.push(...(await scan(page, path, theme)));
      expect(found, found.join("\n")).toEqual([]);
    });

    test(`E2E-11 member and admin pages have no serious or critical violations (${theme})`, async ({
      browser,
      browserName,
    }) => {
      test.setTimeout(240_000);
      const member = await themedMember(browser, browserName, theme, "Axe Reader");
      const entry = SHELF[theme === "light" ? 1 : 2];
      if (!entry) throw new Error("fixture shelf is too short");
      const work = await workIdFor(member, entry.isbn);
      const copy = await addCopy(member, work, "for_sale");
      const wanted = await member.page.request.post("/api/v1/wanted", {
        headers: member.headers,
        data: { workId: await workIdFor(member, SHELF[3]?.isbn ?? entry.isbn) },
      });
      expect(wanted.status()).toBe(201);
      const wantedId = ((await wanted.json()) as { id: string }).id;

      const found: string[] = [];
      for (const path of [
        ...MEMBER,
        `/library/${copy}`,
        `/wanted/${wantedId}`,
        `/l/${copy}`,
        `/b/${work}`,
        `/u/${member.handle}`,
      ]) {
        found.push(...(await scan(member.page, path, theme)));
      }

      const admin = await themedMember(
        browser,
        browserName,
        theme,
        "Ada Admin",
        `e2e-admin-${browserName}-${theme}@example.com`,
      );
      for (const path of ADMIN) found.push(...(await scan(admin.page, path, theme)));
      expect(found, found.join("\n")).toEqual([]);
    });
  });
}

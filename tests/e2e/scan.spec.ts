/**
 * E2E-02 (SPEC.md §8.1, §9 M3 acceptance criterion 1): scan notice → upload the
 * fixture shelf photo → fake Gemini reads three spines → the queue matches them
 * against fake Open Library → review → confirm → the books are in the library. @scan
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInNewMember } from "./member.ts";

const SHELF = new URL("./fixtures/shelf.jpg", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);

test.describe("E2E-02 shelf scan @scan", () => {
  test("E2E-02 scan a shelf, review the matches and add them to the library", async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    await signInNewMember(page, browserName);

    await page.goto("/scan");
    // FR-SCAN-13: the one-time notice comes first.
    await page.getByRole("button", { name: "I understand" }).click();
    await page.getByLabel(/Shelf name/).fill("Living room, top");
    await page.getByLabel("Upload a photo").setInputFiles(SHELF);
    await page.getByRole("button", { name: "Read this shelf" }).click();

    await expect(page).toHaveURL(/\/scan\/scn_/, { timeout: 30_000 });
    await expect(page.getByText("We found 3 books.", { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    for (const title of ["The Name of the Wind", "Dune", "Middlemarch"])
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    const reviewAxe = await new AxeBuilder({ page }).analyze();
    expect(reviewAxe.violations).toEqual([]);

    await page.getByRole("button", { name: "Add 3 books to my shelf" }).click();
    await expect(page.getByText("3 books added to your shelf").first()).toBeVisible();

    await page.goto("/library");
    for (const title of ["The Name of the Wind", "Dune", "Middlemarch"])
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    // FR-SCAN-11: the location is "{shelfLabel} · {row}, {ordinal} from left".
    await page.getByRole("link", { name: /Dune/ }).first().click();
    await expect(page.getByText("Living room, top")).toBeVisible();
  });
});

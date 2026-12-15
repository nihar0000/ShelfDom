/**
 * E2E-03 (SPEC.md §8.1, §9 M3 acceptance criterion 2): add a book by ISBN →
 * "Do I own it?" says it is on the shelf → edit the copy into a listing. @library
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInNewMember } from "./member.ts";

const ISBN = "9780141439518";

test.describe("E2E-03 library and ownership @library", () => {
  test("E2E-03 add by ISBN, check ownership, then list the copy for sale", async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    await signInNewMember(page, browserName);

    await page.goto("/add?tab=barcode");
    await page.getByLabel(/^ISBN/).fill(ISBN);
    await page.getByRole("button", { name: "Look up" }).click();
    await expect(page.getByText("Pride and Prejudice").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Pride and Prejudice added to your shelf").first()).toBeVisible();

    // FR-OWN-01: "Do I own it?" by the same ISBN.
    await page.goto("/check");
    await page.getByRole("tab", { name: "Barcode" }).click();
    await page.getByLabel(/^ISBN/).fill(ISBN);
    await page.getByRole("button", { name: "Look up" }).click();
    await expect(page.getByText("On your shelf", { exact: true })).toBeVisible({ timeout: 20_000 });
    // shortcut: axe crashes Playwright's Firefox page process here (the page itself stays
    // stable without axe); scanned on Chromium and WebKit only. Retry on the next Playwright upgrade.
    if (browserName !== "firefox") {
      const checkAxe = await new AxeBuilder({ page }).analyze();
      expect(checkAxe.violations).toEqual([]);
    }

    // FR-LIB-06: a for-sale listing needs a condition and a price.
    await page.goto("/library");
    await page
      .getByRole("link", { name: /Pride and Prejudice/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Edit details" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: /^Visibility/ }).click();
    await page.getByRole("option", { name: "For sale" }).click();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByText(/condition/i).first()).toBeVisible();
    await dialog.getByRole("combobox", { name: /Condition/ }).click();
    await page.getByRole("option", { name: "Very good" }).click();
    await dialog.getByLabel(/Asking price/).fill("12.50");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("$12.50").first()).toBeVisible();
  });
});

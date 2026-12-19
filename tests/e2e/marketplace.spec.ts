/**
 * E2E-04 and the report and block parts of E2E-08 (SPEC.md §8.1, §9 M4
 * acceptance criterion 1). Two members in separate browser contexts; set-up
 * that isn't under test (adding the seller's copy) goes through the API.
 * @marketplace
 */
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { E2E_ISBN } from "./fake-upstream/catalog.ts";
import { type SignedInMember, signInNewMember } from "./member.ts";

const TITLE = "Pride and Prejudice";

interface Actor extends SignedInMember {
  page: Page;
}

async function newMember(browser: Browser, browserName: string, name: string): Promise<Actor> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const member = await signInNewMember(page, browserName, name);
  return { ...member, page };
}

async function workId(actor: Actor): Promise<string> {
  const res = await actor.page.request.get(`/api/v1/books/isbn/${E2E_ISBN}`, {
    headers: actor.headers,
  });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { work: { id: string } }).work.id;
}

/** The seller's copy, listed for sale at $12.50; returns its copy ID. */
async function listCopy(seller: Actor, work: string): Promise<string> {
  const res = await seller.page.request.post("/api/v1/library", {
    headers: seller.headers,
    data: {
      workId: work,
      addedVia: "barcode",
      visibility: "for_sale",
      condition: "very_good",
      askingPriceCents: 1250,
    },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { copy: { id: string } }).copy.id;
}

async function expectNoAxeViolations(page: Page, browserName: string) {
  // shortcut: axe crashes Playwright's Firefox page process (see library.spec.ts);
  // scanned on Chromium and WebKit only. Retry on the next Playwright upgrade.
  if (browserName === "firefox") return;
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations).toEqual([]);
}

test.describe("E2E-04 marketplace @marketplace", () => {
  test("E2E-04 wanted match → offer → counter → accept → messages → confirm → review → shelf", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(180_000);
    const seller = await newMember(browser, browserName, "Sam Seller");
    const buyer = await newMember(browser, browserName, "Bea Buyer");
    const work = await workId(buyer);

    // FR-WANT-01: the buyer adds the book to their wanted list from the book page.
    await buyer.page.goto(`/b/${work}`);
    await buyer.page.getByRole("button", { name: "Add to wanted list" }).click();
    const wantedDialog = buyer.page.getByRole("dialog");
    await wantedDialog.getByRole("button", { name: "Add to wanted list" }).click();
    await expect(wantedDialog).toBeHidden();
    await expect(buyer.page.getByRole("link", { name: "On your wanted list" })).toBeVisible();

    // FR-WANT-02: the seller lists a copy; the queue job notifies the buyer.
    const copyId = await listCopy(seller, work);
    // Parallel tests list the same book nearby, so pick this seller's copy.
    const match = buyer.page
      .getByRole("link", { name: new RegExp(`${TITLE} is available nearby`) })
      .and(buyer.page.locator(`[href="/l/${copyId}"]`));
    await expect(async () => {
      await buyer.page.goto("/notifications");
      await expect(match.first()).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await expectNoAxeViolations(buyer.page, browserName);
    await match.first().click();
    await expect(buyer.page).toHaveURL(new RegExp(`/l/${copyId}$`));

    // FR-OFF-01: a $10 cash offer.
    await expect(buyer.page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expectNoAxeViolations(buyer.page, browserName);
    await buyer.page.getByRole("button", { name: "Make an offer" }).click();
    const offerDialog = buyer.page.getByRole("dialog");
    await offerDialog.getByLabel(/Your offer/).fill("10");
    await offerDialog.getByRole("button", { name: "Send offer" }).click();
    await expect(buyer.page).toHaveURL(/\/offers\/off_/);

    // FR-OFF-07: the seller counters at $11.
    await seller.page.goto("/offers");
    await seller.page
      .getByRole("link", { name: new RegExp(TITLE) })
      .first()
      .click();
    await seller.page.getByRole("button", { name: "Counter" }).click();
    const counterDialog = seller.page.getByRole("dialog");
    await counterDialog.getByLabel(/Your offer/).fill("11");
    await counterDialog.getByRole("button", { name: "Counter" }).click();
    await expect(counterDialog).toBeHidden();

    // FR-OFF-06: the buyer accepts the counter and lands on the trade.
    await buyer.page.goto("/offers");
    await buyer.page
      .getByRole("link", { name: new RegExp(TITLE) })
      .first()
      .click();
    await expect(buyer.page.getByText("$11.00").first()).toBeVisible();
    await buyer.page.getByRole("button", { name: "Accept" }).click();
    await buyer.page.getByRole("dialog").getByRole("button", { name: "Accept" }).click();
    await expect(buyer.page).toHaveURL(/\/trades\/trd_/);
    const tradeUrl = buyer.page.url();
    await expect(buyer.page.getByText("Before you meet")).toBeVisible();
    await expectNoAxeViolations(buyer.page, browserName);

    // FR-MSG-03/04: the buyer writes; the seller sees it in the thread.
    await buyer.page.getByRole("link", { name: "Open conversation" }).click();
    await buyer.page.getByLabel("Message", { exact: true }).fill("Library on Saturday at 10?");
    await buyer.page.getByRole("button", { name: "Send" }).click();
    await expect(buyer.page.getByRole("log").getByText("Library on Saturday at 10?")).toBeVisible();
    await seller.page.goto("/messages");
    await seller.page
      .getByRole("link", { name: new RegExp(buyer.handle) })
      .first()
      .click();
    await expect(
      seller.page.getByRole("log").getByText("Library on Saturday at 10?"),
    ).toBeVisible();
    await seller.page.getByLabel("Message", { exact: true }).fill("See you there.");
    await seller.page.getByRole("button", { name: "Send" }).click();
    // Polling (every 10 s) brings the reply to the buyer without a reload.
    await expect(buyer.page.getByRole("log").getByText("See you there.")).toBeVisible({
      timeout: 25_000,
    });

    // FR-TRD-02/03: both confirm; the buyer adds the book to their shelf.
    await seller.page.goto(tradeUrl);
    await seller.page.getByRole("button", { name: "Confirm trade" }).click();
    await expect(seller.page.getByText(/You confirmed/).first()).toBeVisible();
    await buyer.page.goto(tradeUrl);
    await expect(
      buyer.page.getByRole("checkbox", { name: "Add the book I receive to my shelf" }),
    ).toBeChecked();
    await buyer.page.getByRole("button", { name: "Confirm trade" }).click();
    await expect(buyer.page.getByText("Trade complete").first()).toBeVisible();

    // FR-TRD-05: the buyer reviews the seller.
    await buyer.page.locator("label").filter({ hasText: "5 stars" }).click();
    await buyer.page.getByLabel("Comment (optional)").fill("Friendly and on time.");
    await buyer.page.getByRole("button", { name: "Post review" }).click();
    await expect(buyer.page.getByRole("heading", { name: "Your review" })).toBeVisible();

    // FR-TRD-03: the book is now on the buyer's shelf.
    await buyer.page.goto("/library");
    await expect(buyer.page.getByRole("link", { name: new RegExp(TITLE) }).first()).toBeVisible();
  });
});

test.describe("E2E-08 report and block @marketplace", () => {
  test("E2E-08 report a listing, then block the seller and lose sight of their books", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const seller = await newMember(browser, browserName, "Rex Seller");
    const viewer = await newMember(browser, browserName, "Val Viewer");
    const copyId = await listCopy(seller, await workId(seller));

    // FR-SAFE-01: report the listing.
    await viewer.page.goto(`/l/${copyId}`);
    await viewer.page.getByRole("button", { name: "Report" }).click();
    const report = viewer.page.getByRole("dialog");
    await report.getByRole("radio").first().check();
    await report.getByLabel(/Details/).fill("Looks like a scam listing.");
    await report.getByRole("button", { name: /report/i }).click();
    await expect(report).toBeHidden();
    await expect(viewer.page.getByText(/Thanks|report/i).first()).toBeVisible();

    // FR-SAFE-03: block the seller from their profile.
    await viewer.page.goto(`/u/${seller.handle}`);
    await expect(viewer.page.getByRole("heading", { level: 1, name: "Rex Seller" })).toBeVisible();
    await expectNoAxeViolations(viewer.page, browserName);
    await viewer.page.getByRole("button", { name: "Block" }).click();
    await viewer.page.getByRole("dialog").getByRole("button", { name: /Block/ }).click();
    await expect(viewer.page.getByRole("button", { name: "Unblock" })).toBeVisible();

    // R-6: the seller's listing is hidden from the viewer, and the viewer can't offer.
    await viewer.page.goto(`/l/${copyId}`);
    await expect(
      viewer.page.getByRole("heading", { level: 1, name: "We couldn't find that listing." }),
    ).toBeVisible();
  });
});

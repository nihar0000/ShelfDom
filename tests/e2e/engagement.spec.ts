/**
 * E2E-05, E2E-06 and E2E-07 (SPEC.md §8.1, §9 M5 acceptance criterion 1):
 * lending, the Crest and Tales. Set-up that isn't under test (adding copies)
 * goes through the API; the fake upstream stands in for Open Library,
 * Wikipedia and Gemini.
 * @engagement
 */
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { SHELF } from "./fake-upstream/catalog.ts";
import { addCopy, expectNoAxeViolations, newMember, workIdFor } from "./member.ts";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Each browser project asks for a different book's Tale, so the three runs don't share one. */
const TALE_BOOK: Record<string, (typeof SHELF)[number]> = {
  chromium: SHELF[0] as (typeof SHELF)[number],
  firefox: SHELF[1] as (typeof SHELF)[number],
  webkit: SHELF[3] as (typeof SHELF)[number],
};

async function expectListingVisible(page: Page, copyId: string, title: string) {
  await page.goto(`/l/${copyId}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** A lent copy's listing says it has gone, with no way to make an offer. */
async function expectListingGone(page: Page, copyId: string) {
  await page.goto(`/l/${copyId}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "This book has found a new home." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Make an offer" })).toHaveCount(0);
}

test.describe("E2E-05 lending @engagement", () => {
  test("E2E-05 lend a copy → it disappears from listings → mark returned", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const owner = await newMember(browser, browserName, "Lou Lender");
    const viewer = await newMember(browser, browserName, "Vic Viewer");
    const book = SHELF[2] as (typeof SHELF)[number];
    const copyId = await addCopy(owner, await workIdFor(owner, book.isbn), "for_sale");
    await expectListingVisible(viewer.page, copyId, book.title);

    // FR-LOAN-01/02: lend it to a friend by name; the copy leaves the listings.
    await owner.page.goto(`/library/${copyId}`);
    await owner.page.getByRole("button", { name: "Lend" }).click();
    const dialog = owner.page.getByRole("dialog");
    await dialog.getByLabel(/Their name/).fill("Alex");
    await dialog.getByRole("button", { name: "Lend" }).click();
    await expect(dialog).toBeHidden();
    await expect(owner.page.getByText("Loan saved.").first()).toBeVisible();
    await expectListingGone(viewer.page, copyId);

    // FR-LOAN-06: the loan shows under Lent out; FR-LOAN-05: mark it returned.
    await owner.page.goto("/loans");
    const loan = owner.page.getByRole("listitem").filter({ hasText: "Lent to Alex" });
    await expect(loan).toBeVisible();
    await expectNoAxeViolations(owner.page, browserName);
    await loan.getByRole("button", { name: "Mark returned" }).click();
    await expect(owner.page.getByText("Marked as returned.").first()).toBeVisible();
    await expectListingVisible(viewer.page, copyId, book.title);
  });
});

test.describe("E2E-06 Crest @engagement", () => {
  test("E2E-06 a seeded library earns its Crest and the share card downloads as a PNG", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(150_000);
    const member = await newMember(browser, browserName, "Cora Crest");
    const add = async (books: typeof SHELF) => {
      for (const book of books) await addCopy(member, await workIdFor(member, book.isbn));
    };

    // FR-CREST-03: nine works are one short of the minimum.
    await add(SHELF.slice(0, 9));
    await member.page.goto("/crest");
    await expect(member.page.getByText(/Add 1 more books to earn your Crest/)).toBeVisible();

    // Ten or more eligible works: the Crest is forged with a tier.
    await add(SHELF.slice(9));
    await member.page.reload();
    await expect(member.page.getByRole("heading", { level: 1, name: "Your Crest" })).toBeVisible();
    await expect(
      member.page.getByText(/^(Squire|Knight|Baron|Duke|Sovereign)$/).first(),
    ).toBeVisible();
    await expect(member.page.getByRole("heading", { name: "Rarest finds" })).toBeVisible();
    await expectNoAxeViolations(member.page, browserName);

    // FR-CREST-08: with no file sharing, the card downloads.
    await member.page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "canShare", {
        value: undefined,
        configurable: true,
      });
    });
    await member.page.reload();
    const download = member.page.waitForEvent("download");
    await member.page.getByRole("button", { name: "Share" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`shelfdom-crest-${member.handle}.png`);
    const bytes = await readFile(await file.path());
    expect([...bytes.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
  });
});

test.describe("E2E-07 Tales @engagement", () => {
  test("E2E-07 request a Tale → writing → ready with sources; Listen toggles aria-pressed", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const member = await newMember(browser, browserName, "Tal Listener");
    const book = TALE_BOOK[browserName] as (typeof SHELF)[number];
    const work = await workIdFor(member, book.isbn);
    // Test double for the Web Speech API: headless browsers have no voices.
    await member.page.addInitScript(() => {
      const synth = { speak() {}, cancel() {}, pause() {}, resume() {}, getVoices: () => [] };
      Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class {
          constructor(public text: string) {}
        },
        configurable: true,
      });
    });

    await member.page.goto(`/b/${work}`);
    const tale = member.page.getByRole("region", { name: "Tale" });
    await tale.getByRole("button", { name: "Hear its tale" }).click();
    // FR-TALE-02: the job is queued; the panel says the scribe is writing.
    await expect(tale.getByRole("status")).toHaveText(/The scribe is writing/);

    // FR-TALE-04/05: the Tale, its AI label and its sources with licences.
    await expect(tale.getByText("A quiet classic with a long and curious history.")).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      tale.getByText("Written by AI from the sources below. It may contain mistakes."),
    ).toBeVisible();
    await expect(tale.getByText("Sources", { exact: true })).toBeVisible();
    await expect(tale.getByRole("link", { name: new RegExp(book.title) }).first()).toBeVisible();
    await expect(tale.getByText(/CC BY-SA/).first()).toBeVisible();
    await expectNoAxeViolations(member.page, browserName);

    // FR-TALE-06: Listen is a toggle button.
    const listen = tale.getByRole("button", { name: "Listen" });
    await expect(listen).toHaveAttribute("aria-pressed", "false");
    await listen.click();
    await expect(listen).toHaveAttribute("aria-pressed", "true");
  });
});

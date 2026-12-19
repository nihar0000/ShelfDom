/**
 * E2E-09 (SPEC.md §8.1, §9 M5 acceptance criterion 1; FR-PRIV-01, FR-PRIV-02,
 * §6.11.6): download your data, delete the account, and sign in again to a
 * fresh account.
 * @privacy
 */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { SHELF } from "./fake-upstream/catalog.ts";
import { addCopy, expectNoAxeViolations, newMember, signInByEmail, workIdFor } from "./member.ts";

/** §4.7.15 export file sections. */
const EXPORT_SECTIONS = [
  "exportedAt",
  "user",
  "copies",
  "wanted",
  "loans",
  "offers",
  "trades",
  "conversations",
  "reviewsGiven",
  "reviewsReceived",
  "notifications",
  "scans",
  "sessions",
];

test.describe("E2E-09 privacy @privacy", () => {
  test("E2E-09 download data, delete the account, sign in again to a fresh account", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const member = await newMember(browser, browserName, "Dee Leaver");
    const book = SHELF[4] as (typeof SHELF)[number];
    await addCopy(member, await workIdFor(member, book.isbn));
    const before = (await (
      await member.page.request.get("/api/v1/me", { headers: member.headers })
    ).json()) as { id: string };

    // FR-PRIV-01: the export downloads as JSON with every section.
    await member.page.goto("/settings/data");
    await expect(member.page.getByRole("heading", { level: 1, name: "Your data" })).toBeVisible();
    await expectNoAxeViolations(member.page, browserName);
    const download = member.page.waitForEvent("download");
    await member.page.getByRole("button", { name: "Download my data" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      new RegExp(`^shelfdom-export-${member.handle}-\\d{4}-\\d{2}-\\d{2}\\.json$`),
    );
    const exported = JSON.parse(await readFile(await file.path(), "utf8")) as {
      user: { email: string; handle: string };
      copies: { title: string }[];
    };
    expect(Object.keys(exported)).toEqual(expect.arrayContaining(EXPORT_SECTIONS));
    expect(exported.user).toMatchObject({ email: member.email, handle: member.handle });
    expect(exported.copies.map((copy) => copy.title)).toEqual([book.title]);

    // FR-PRIV-02: delete, confirming with the handle; the member lands signed out.
    await member.page.getByRole("button", { name: "Delete my account" }).click();
    const dialog = member.page.getByRole("dialog");
    await dialog.getByLabel(/Type your handle/).fill(member.handle);
    await dialog.getByRole("button", { name: "Delete forever" }).click();
    await expect(member.page).toHaveURL(/\/$/);
    await expect(member.page.getByText("Your account was deleted.").first()).toBeVisible();
    const signedOut = await member.page.request.get("/api/v1/me", { headers: member.headers });
    expect(signedOut.status()).toBe(401);

    // §6.11.6: the same email starts a fresh, un-onboarded account.
    const headers = await signInByEmail(member.page, member.email);
    const after = (await (await member.page.request.get("/api/v1/me", { headers })).json()) as {
      id: string;
      status: string;
    };
    expect(after.status).toBe("pending_onboarding");
    expect(after.id).not.toBe(before.id);
    await member.page.goto("/home");
    await expect(member.page).toHaveURL(/\/onboarding$/);
  });
});

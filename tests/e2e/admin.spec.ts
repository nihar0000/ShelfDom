/**
 * The admin part of E2E-08 (SPEC.md §8.1, §9 M5 acceptance criterion 1;
 * FR-ADMIN-01 to 03). The member-side report and block are covered in
 * `marketplace.spec.ts`; here the report is filed through the API and an
 * admin (an `ADMIN_EMAILS` address, one per browser project) resolves it.
 * @admin
 */
import { expect, test } from "@playwright/test";
import { E2E_ISBN } from "./fake-upstream/catalog.ts";
import { addCopy, expectNoAxeViolations, newMember, workIdFor } from "./member.ts";

test.describe("E2E-08 admin resolves a report @admin", () => {
  test("E2E-08 admin removes a reported listing; members can't reach /admin", async ({
    browser,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const seller = await newMember(browser, browserName, "Sly Seller");
    const reporter = await newMember(browser, browserName, "Ria Reporter");
    const copyId = await addCopy(seller, await workIdFor(seller, E2E_ISBN), "for_sale");
    const filed = await reporter.page.request.post("/api/v1/reports", {
      headers: reporter.headers,
      data: {
        targetType: "copy",
        targetId: copyId,
        reason: "scam_or_fraud",
        details: "Asks for a deposit up front.",
      },
    });
    expect(filed.status()).toBe(201);
    const { id: reportId } = (await filed.json()) as { id: string };

    // FR-ADMIN-01: members get the not-found page at /admin.
    await reporter.page.goto("/admin");
    await expect(
      reporter.page.getByRole("heading", { name: "This page has wandered off the shelf" }),
    ).toBeVisible();

    const admin = await newMember(
      browser,
      browserName,
      "Ada Admin",
      `e2e-admin-${browserName}@example.com`,
    );
    await admin.page.goto("/admin");
    await expect(admin.page.getByRole("heading", { level: 1, name: "Admin" })).toBeVisible();
    await expect(admin.page.getByText("Open reports")).toBeVisible();
    await expectNoAxeViolations(admin.page, browserName);

    // FR-ADMIN-02: open the report, remove the listing, leave a note.
    await admin.page.goto(`/admin/reports/${reportId}`);
    await expect(admin.page.getByRole("heading", { level: 1, name: "Report" })).toBeVisible();
    await expect(admin.page.getByText("Asks for a deposit up front.")).toBeVisible();
    await expectNoAxeViolations(admin.page, browserName);
    await admin.page.getByRole("radio", { name: "Remove content" }).check();
    await admin.page.getByLabel(/Note \(for the record\)/).fill("Deposit scam pattern.");
    await admin.page.getByRole("button", { name: "Resolve report" }).click();
    await expect(admin.page).toHaveURL(/\/admin\/reports$/);
    await expect(admin.page.getByText("Report resolved.").first()).toBeVisible();

    // The report stays resolved, and the listing is gone for everyone.
    await admin.page.goto(`/admin/reports/${reportId}`);
    await expect(admin.page.getByText("Resolved: Remove content.")).toBeVisible();
    await reporter.page.goto(`/l/${copyId}`);
    await expect(
      reporter.page.getByRole("heading", { level: 1, name: "We couldn't find that listing." }),
    ).toBeVisible();
  });
});

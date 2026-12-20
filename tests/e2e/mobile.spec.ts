/**
 * E2E-12 mobile layout on WebKit (SPEC.md §8.3, §5.3, §5.7): bottom tabs,
 * dialogs as bottom sheets, and the camera falling back to photo upload.
 * Runs on the iPhone project only.
 * @mobile
 */
import { expect, test } from "@playwright/test";
import { SHELF } from "./fake-upstream/catalog.ts";
import { addCopy, newMember, signInNewMember, workIdFor } from "./member.ts";

const SHELF_PHOTO = new URL("./fixtures/shelf.jpg", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);

test.describe("E2E-12 mobile layout @mobile", () => {
  test.beforeEach(({ browserName, isMobile }) => {
    test.skip(browserName !== "webkit" || !isMobile, "the iPhone (WebKit) project only");
  });

  test("E2E-12 bottom tabs sit at the bottom of the screen and navigate", async ({
    page,
    browserName,
  }) => {
    await signInNewMember(page, browserName, "Tab Tapper");
    await page.goto("/home");
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("no viewport");
    // One visible main navigation on a phone: the tab bar (the sidebar is hidden).
    const tabs = page.getByRole("navigation", { name: "Main" });
    await expect(tabs).toHaveCount(1);
    const box = await tabs.boundingBox();
    expect(box?.width).toBe(viewport.width);
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(viewport.height);
    for (const name of ["Home", "Library", "Scan", "Explore", "Messages"]) {
      const link = tabs.getByRole("link", { name, exact: true });
      await expect(link).toBeVisible();
      const target = await link.boundingBox();
      // §5.7 touch targets: at least 44 × 44 CSS pixels.
      expect(target?.width).toBeGreaterThanOrEqual(44);
      expect(target?.height).toBeGreaterThanOrEqual(44);
    }
    await tabs.getByRole("link", { name: "Library", exact: true }).tap();
    await expect(page).toHaveURL(/\/library$/);
    await expect(tabs.getByRole("link", { name: "Library", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("E2E-12 dialogs open as bottom sheets", async ({ browser, browserName }) => {
    const member = await newMember(browser, browserName, "Sheet Reader");
    const entry = SHELF[4];
    if (!entry) throw new Error("fixture shelf is too short");
    const copy = await addCopy(member, await workIdFor(member, entry.isbn));
    const { page } = member;
    await page.goto(`/library/${copy}`);
    await page.getByRole("button", { name: "Lend" }).tap();
    const sheet = page.getByRole("dialog", { name: "Lend this book" });
    await expect(sheet).toBeVisible();
    const viewport = page.viewportSize();
    const box = await sheet.boundingBox();
    expect(box?.width).toBe(viewport?.width);
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(viewport?.height);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("E2E-12 when the camera is unavailable, the scan page offers photo upload", async ({
    page,
    browserName,
  }) => {
    await page.addInitScript(() => {
      // The member said no to the camera prompt.
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    });
    await signInNewMember(page, browserName, "Camera Shy");
    await page.goto("/scan");
    await page.getByRole("button", { name: "I understand" }).tap();
    await page.getByRole("button", { name: "Use camera" }).tap();
    await expect(page.getByText(/We can't use your camera\. Upload a photo instead/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Use camera" })).toBeHidden();
    await page.getByLabel("Upload a photo").setInputFiles(SHELF_PHOTO);
    await expect(page.getByRole("img", { name: "Preview of your shelf photo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Read this shelf" })).toBeEnabled();
  });
});

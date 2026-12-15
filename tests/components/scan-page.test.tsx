/**
 * Scan capture screen (SPEC.md §2.3.4, FR-SCAN-13, E-2.1, E-2.9).
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

// jsdom has no canvas or createImageBitmap; the resize is covered by tests/unit (FR-SCAN-02).
vi.mock("../../src/web/lib/image.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/web/lib/image.ts")>()),
  prepareScanImage: async (photo: Blob) => photo,
}));

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const QUOTA = {
  usedToday: 0,
  limit: 5,
  resetsAt: "2026-12-11T00:00:00.000Z",
  globalAvailable: true,
};

function stubScanPage() {
  const api = stubApi(makeMe({ scanNoticeAcknowledged: true }), (call) =>
    call.path === "/scans/quota" ? { body: QUOTA } : undefined,
  );
  const base = api.spy.getMockImplementation();
  let uploads = 0;
  // Upload bodies are image bytes, not JSON: answer them before the JSON stub parses the body.
  api.spy.mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (init?.method === "POST" && url.includes("/api/v1/scans?")) {
      uploads += 1;
      throw new TypeError("Failed to fetch");
    }
    if (!base) throw new Error("no base stub");
    return base(input, init);
  });
  return { uploads: () => uploads };
}

describe("§2.3.4 /scan", () => {
  it("E-2.1 without camera access it offers Upload a photo with how to re-enable the camera", async () => {
    stubScanPage();
    const user = userEvent.setup();
    renderRoute("/scan");
    await user.click(await screen.findByRole("button", { name: "Use camera" }, { timeout: 5000 }));
    expect(
      await screen.findByText(/allow camera access in your browser settings/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Upload a photo")).toBeInTheDocument();
  });

  it("E-2.9 an interrupted upload retries once, then offers Try again with the photo kept", async () => {
    const stub = stubScanPage();
    const user = userEvent.setup();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    renderRoute("/scan");
    const input = await screen.findByLabelText("Upload a photo", {}, { timeout: 5000 });
    await user.upload(
      input,
      new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "shelf.jpg", { type: "image/jpeg" }),
    );
    await user.click(screen.getByRole("button", { name: "Read this shelf" }));
    expect(
      await screen.findByText("The upload didn't finish. Your photo is still here."),
    ).toBeInTheDocument();
    expect(stub.uploads()).toBe(2);
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled());
    expect(screen.getByRole("img", { name: /photo/i })).toHaveAttribute("src", "blob:preview");
  });
});

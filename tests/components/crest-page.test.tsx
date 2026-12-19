/** `/crest` (SPEC.md §2.3.16, J8, FR-CREST-03 to 08). */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Crest } from "../../src/shared/schemas/crest.ts";
import { makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

const share = vi.hoisted(() => ({
  drawShareCard: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  shareOrDownload: vi.fn(async (_blob: Blob, _filename: string, _title: string) => undefined),
}));
vi.mock("../../src/web/lib/share-card.ts", () => share);

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const WAIT = { timeout: 5000 };
const ME = makeMe();

const RARE = {
  id: "wrk_01JEXAMPLE0000000000000001",
  title: "The Voynich Commentaries",
  subtitle: null,
  authors: ["Anon"],
  firstPublishYear: 1912,
  cover: null,
  slug: "the-voynich-commentaries",
  description: null,
  rarity: 0.9,
};

const CREST: Crest = {
  eligible: true,
  eligibleWorks: 42,
  worksNeeded: 0,
  score: 0.19,
  tier: "baron",
  nextTier: { tier: "duke", threshold: 0.22 },
  percentile: 87,
  rarestFinds: [RARE],
  computedAt: "2026-12-18T07:30:00.000Z",
};

describe("/crest", () => {
  it("FR-CREST-04 FR-CREST-05 FR-CREST-06 shows the tier, percentile and rarest finds", async () => {
    stubApi(ME, (call) => (call.path === "/me/crest" ? { body: CREST } : undefined));
    renderRoute("/crest");
    expect(await screen.findByText("Baron", {}, WAIT)).toBeInTheDocument();
    expect(screen.getByText("Rarer than 87% of Shelfdom readers")).toBeInTheDocument();
    expect(screen.getByText("Duke at 0.22")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: RARE.title })).toHaveAttribute(
      "href",
      `/b/${RARE.id}/${RARE.slug}`,
    );
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-CREST-08 Share draws the card and shares or downloads it", async () => {
    stubApi(ME, (call) => (call.path === "/me/crest" ? { body: CREST } : undefined));
    const user = userEvent.setup();
    renderRoute("/crest");
    await user.click(await screen.findByRole("button", { name: "Share" }, WAIT));
    await waitFor(() => expect(share.shareOrDownload).toHaveBeenCalledTimes(1), WAIT);
    expect(share.drawShareCard).toHaveBeenCalledWith(
      expect.objectContaining({
        handle: ME.handle,
        tier: "baron",
        tierName: "Baron",
        nextThreshold: 0.22,
        rarestTitles: [RARE.title],
      }),
    );
    expect(share.shareOrDownload.mock.calls[0]?.[1]).toBe(`shelfdom-crest-${ME.handle}.png`);
  });

  it("FR-CREST-03 without 10 eligible works, says how many more are needed", async () => {
    stubApi(ME, (call) =>
      call.path === "/me/crest"
        ? {
            body: {
              ...CREST,
              eligible: false,
              eligibleWorks: 7,
              worksNeeded: 3,
              score: null,
              tier: null,
              nextTier: null,
              percentile: null,
              rarestFinds: [],
            },
          }
        : undefined,
    );
    renderRoute("/crest");
    expect(
      await screen.findByText(/Add 3 more books to earn your Crest\./, {}, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Scan a shelf" })).toHaveAttribute("href", "/scan");
  });
});

/**
 * Scan review screen (SPEC.md FR-SCAN-10, FR-SCAN-11, E-2.3 to E-2.5, §5.5):
 * default ticks, keyboard selection, accessibility and the confirm request.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Work } from "../../src/shared/schemas/books.ts";
import type { Scan, ScanItem } from "../../src/shared/schemas/scans.ts";
import { makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const work = (id: string, title: string, author: string): Work => ({
  id,
  title,
  subtitle: null,
  authors: [author],
  firstPublishYear: 1965,
  cover: null,
  slug: title.toLowerCase().replace(/\W+/g, "-"),
  description: null,
  rarity: 0.5,
});

const item = (n: number, overrides: Partial<ScanItem>): ScanItem => ({
  id: `sci_01JEXAMPLE00000000000000${n}`,
  position: n,
  rawTitle: `Raw ${n}`,
  rawAuthor: null,
  aiConfidence: 0.9,
  row: 1,
  orderInRow: n,
  status: "matched",
  match: null,
  isDuplicate: false,
  locationHint: `Hall · top row, ${n} from left`,
  ...overrides,
});

const SCAN: Scan = {
  id: "scn_01JEXAMPLE0000000000000000",
  shelfLabel: "Hall",
  status: "ready",
  imageQuality: "good",
  detectedCount: 4,
  resolvedCount: 4,
  createdAt: "2026-12-10T12:00:00.000Z",
  items: [
    item(1, {
      match: { work: work("wrk_01JEXAMPLE0000000000000001", "Dune", "Frank Herbert"), score: 97 },
    }),
    item(2, {
      status: "needs_review",
      match: { work: work("wrk_01JEXAMPLE0000000000000002", "Emma", "Jane Austen"), score: 76 },
    }),
    item(3, { status: "unmatched", rawTitle: "Blurry spine" }),
    item(4, {
      isDuplicate: true,
      match: {
        work: work("wrk_01JEXAMPLE0000000000000003", "Middlemarch", "George Eliot"),
        score: 95,
      },
    }),
  ],
};

function stubScan() {
  return stubApi(makeMe({ scanNoticeAcknowledged: true }), (call) => {
    if (call.method === "GET" && call.path.startsWith(`/scans/${SCAN.id}`)) return { body: SCAN };
    if (call.method === "POST" && call.path === `/scans/${SCAN.id}/confirm`)
      return { status: 201, body: { created: 2, copies: [] } };
    return undefined;
  });
}

describe("FR-SCAN-10 /scan/:scanId review", () => {
  it("FR-SCAN-10 E-2.3 E-2.5 ticks confident matches only; doubtful, unmatched and duplicates start unticked", async () => {
    stubScan();
    renderRoute(`/scan/${SCAN.id}`);
    const dune = await screen.findByRole("checkbox", { name: /Dune/ }, { timeout: 5000 });
    expect(dune).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Emma/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Middlemarch/ })).not.toBeChecked();
    expect(screen.getByText("Check this one")).toBeInTheDocument();
    expect(screen.getByText("Already on your shelf")).toBeInTheDocument();
    expect(screen.getByText("We couldn't find this one")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 1 book to my shelf" })).toBeEnabled();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-SCAN-11 review can be completed by keyboard alone; confirm sends add/skip for every item", async () => {
    const api = stubScan();
    const user = userEvent.setup();
    renderRoute(`/scan/${SCAN.id}`);
    const emma = await screen.findByRole("checkbox", { name: /Emma/ }, { timeout: 5000 });
    emma.focus();
    await user.keyboard(" ");
    expect(emma).toBeChecked();
    await user.tab();
    while (
      document.activeElement !== screen.getByRole("button", { name: "Add 2 books to my shelf" })
    )
      await user.tab();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(api.find("POST", `/scans/${SCAN.id}/confirm`)).toHaveLength(1));
    const [confirm] = api.find("POST", `/scans/${SCAN.id}/confirm`);
    expect(confirm?.body).toEqual({
      items: [
        { itemId: SCAN.items[0]?.id, action: "add" },
        { itemId: SCAN.items[1]?.id, action: "add" },
        { itemId: SCAN.items[2]?.id, action: "skip" },
        { itemId: SCAN.items[3]?.id, action: "skip" },
      ],
    });
  });

  it("E-2.4 an unmatched spine offers Search manually with its raw text", async () => {
    stubScan();
    renderRoute(`/scan/${SCAN.id}`);
    const raw = await screen.findByText(/Blurry spine/, {}, { timeout: 5000 });
    const row = raw.closest("li");
    expect(row).not.toBeNull();
    expect(
      within(row as HTMLElement).getByRole("button", { name: /Search manually/ }),
    ).toBeInTheDocument();
  });
});

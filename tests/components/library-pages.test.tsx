/**
 * Library, copy, add, "Do I own it?", book and unfinished-scans screens
 * (SPEC.md §2.3.3, §2.3.6, §2.3.7, §4.7.7, FR-LIB-02 to 06, FR-OWN-01/02, E-2.12).
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Work } from "../../src/shared/schemas/books.ts";
import type { Copy } from "../../src/shared/schemas/library.ts";
import { apiError, makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const WAIT = { timeout: 5000 };

const WORK: Work = {
  id: "wrk_01JEXAMPLE0000000000000001",
  title: "Dune",
  subtitle: null,
  authors: ["Frank Herbert"],
  firstPublishYear: 1965,
  cover: null,
  slug: "dune",
  description: "Desert planet.",
  rarity: 0.4,
};

const COPY: Copy = {
  id: "cpy_01JEXAMPLE0000000000000001",
  work: WORK,
  edition: null,
  visibility: "private",
  availability: "available",
  condition: null,
  askingPriceCents: null,
  sellerNotes: null,
  locationHint: "Hall · top row, 1st from left",
  hiddenFromProfile: false,
  addedVia: "shelf_scan",
  listedAt: null,
  createdAt: "2026-12-09T12:00:00.000Z",
  updatedAt: "2026-12-09T12:00:00.000Z",
  demandLevel: null,
  activeLoan: null,
};

type Handler = Parameters<typeof stubApi>[1];
const member = (handler: Handler) => stubApi(makeMe(), handler);
const page = (items: unknown[]) => ({ body: { items, nextCursor: null } });

describe("§2.3.6 /library", () => {
  it("FR-LIB-02 lists copies and searches with the q filter", async () => {
    const api = member((call) => (call.path.startsWith("/library?") ? page([COPY]) : undefined));
    const user = userEvent.setup();
    renderRoute("/library");
    expect(await screen.findByRole("link", { name: /Dune/ }, WAIT)).toHaveAttribute(
      "href",
      `/library/${COPY.id}`,
    );
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
    await user.type(screen.getByLabelText("Search my books"), "dun");
    await waitFor(() => expect(api.calls.some((c) => c.path.includes("q=dun"))).toBe(true), WAIT);
  });

  it("§2.3.6 an empty library offers scanning and barcode", async () => {
    member((call) => (call.path.startsWith("/library?") ? page([]) : undefined));
    renderRoute("/library");
    expect(
      await screen.findByText("Your shelves await their first tome.", {}, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Scan a shelf" })).toHaveAttribute("href", "/scan");
  });
});

describe("§2.3.7 /library/:copyId", () => {
  const detail = { ...COPY, openOffers: [], loanHistory: [] };

  const quiet = {
    wantedNearby: 0,
    wantedCanada: 0,
    views7d: 0,
    saves: 0,
    offersOpen: 0,
    level: "quiet",
  };

  it("FR-LIB-03 FR-DEM-01 shows the copy with its location, demand and empty offers", async () => {
    member((call) =>
      call.path === `/library/${COPY.id}`
        ? { body: detail }
        : call.path === `/library/${COPY.id}/demand`
          ? { body: quiet }
          : undefined,
    );
    renderRoute(`/library/${COPY.id}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dune" }, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText("Hall · top row, 1st from left")).toBeInTheDocument();
    expect(
      await screen.findByText("No one nearby is seeking this yet.", {}, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText("Quiet")).toBeInTheDocument();
    expect(screen.getByText("No offers yet.")).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-LIB-06 a listing needs a condition and a price before it is sent", async () => {
    const api = member((call) => {
      if (call.method === "GET" && call.path === `/library/${COPY.id}`) return { body: detail };
      if (call.method === "PATCH") return { body: { ...detail, visibility: "for_sale" } };
      return undefined;
    });
    const user = userEvent.setup();
    renderRoute(`/library/${COPY.id}`);
    await user.click(await screen.findByRole("button", { name: "Edit details" }, WAIT));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Asking price/), "abc");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(within(dialog).getByText("Enter a price between $0 and $1,000.")).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/Asking price/));
    await user.type(within(dialog).getByLabelText(/Location hint/), " (moved)");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.find("PATCH", `/library/${COPY.id}`)).toHaveLength(1));
    expect(api.find("PATCH", `/library/${COPY.id}`)[0]?.body).toEqual({
      locationHint: "Hall · top row, 1st from left (moved)",
    });
  });

  it("FR-LIB-04 removing asks first, then deletes and returns to the library", async () => {
    const api = member((call) => {
      if (call.method === "GET" && call.path === `/library/${COPY.id}`) return { body: detail };
      if (call.method === "DELETE") return { status: 204 };
      if (call.path.startsWith("/library?")) return page([]);
      return undefined;
    });
    const user = userEvent.setup();
    const { router } = renderRoute(`/library/${COPY.id}`);
    await user.click(await screen.findByRole("button", { name: "Remove from library" }, WAIT));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/library"));
    expect(api.find("DELETE", `/library/${COPY.id}`)).toHaveLength(1);
  });

  it("§2.3.7 an unknown copy shows the not-found state", async () => {
    member((call) =>
      call.path.startsWith("/library/")
        ? apiError(404, "NOT_FOUND", "We couldn't find that.")
        : undefined,
    );
    renderRoute(`/library/${COPY.id}`);
    expect(
      await screen.findByRole(
        "heading",
        { name: "We couldn't find that book on your shelves." },
        WAIT,
      ),
    ).toBeInTheDocument();
  });
});

describe("§2.3.3 /add and FR-OWN /check", () => {
  it("FR-OWN-02 search marks books on the shelf and adds a private copy", async () => {
    const api = member((call) => {
      if (call.path.startsWith("/books/search?"))
        return { body: { items: [{ ...WORK, ownedByMe: true }] } };
      if (call.method === "POST" && call.path === "/library")
        return { status: 201, body: { copy: COPY, duplicateOf: COPY.id } };
      return undefined;
    });
    const user = userEvent.setup();
    renderRoute("/add?q=dune");
    expect(await screen.findByText("On your shelf", {}, WAIT)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api.find("POST", "/library")).toHaveLength(1));
    expect(api.find("POST", "/library")[0]?.body).toEqual({ workId: WORK.id, addedVia: "search" });
    expect(await screen.findByText("Dune added. You already had a copy.")).toBeInTheDocument();
  });

  it("FR-OWN-01 Do I own it? shows the copies and where they live", async () => {
    member((call) => {
      if (call.path.startsWith("/books/search?"))
        return { body: { items: [{ ...WORK, ownedByMe: true }] } };
      if (call.path.startsWith("/library/check?")) return { body: { owned: true, copies: [COPY] } };
      return undefined;
    });
    const user = userEvent.setup();
    renderRoute("/check");
    await user.type(await screen.findByLabelText("Find a book", {}, WAIT), "dune");
    await user.click(await screen.findByRole("button", { name: "Check" }, WAIT));
    expect(await screen.findByText("On your shelf", { selector: "p" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Hall · top row, 1st from left · On the shelf" }),
    ).toHaveAttribute("href", `/library/${COPY.id}`);
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });
});

describe("§4.7.6 /b/:workId and E-2.12 /scans", () => {
  it("§4.7.6 a member sees nearby copies, wanted count and their own copies", async () => {
    member((call) =>
      call.path.startsWith(`/books/${WORK.id}`)
        ? {
            body: {
              work: WORK,
              editions: [],
              nearby: { listingCount: 2, radiusKm: 25, fromPriceCents: 800 },
              wantedCount: 3,
              myCopies: [COPY],
              myWanted: null,
              taleStatus: null,
              affiliate: null,
            },
          }
        : undefined,
    );
    renderRoute(`/b/${WORK.id}/dune`);
    // Wait for the member shell (the layout switches once the session loads).
    expect(await screen.findByText(/2 copies offered within 25 km/, {}, WAIT)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Dune" })).toBeInTheDocument();
    expect(screen.getByText("3 readers want this book")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your copies" })).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("§2.1 a visitor sees the book page in the public shell", async () => {
    stubApi(null, (call) =>
      call.path.startsWith(`/books/${WORK.id}`)
        ? {
            body: {
              work: WORK,
              editions: [],
              nearby: null,
              wantedCount: 0,
              myCopies: null,
              myWanted: null,
              taleStatus: null,
              affiliate: null,
            },
          }
        : undefined,
    );
    renderRoute(`/b/${WORK.id}/dune`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dune" }, WAIT),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Sign in to see copies offered near you." }),
    ).toBeInTheDocument();
  });

  it("E-2.12 unfinished scans are listed with a link back to review", async () => {
    member((call) =>
      call.path.startsWith("/scans?")
        ? page([
            {
              id: "scn_01JEXAMPLE0000000000000000",
              shelfLabel: "Hall",
              status: "ready",
              detectedCount: 12,
              createdAt: "2026-12-09T12:00:00.000Z",
            },
          ])
        : undefined,
    );
    renderRoute("/scans");
    expect(await screen.findByText("Hall", {}, WAIT)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute(
      "href",
      "/scan/scn_01JEXAMPLE0000000000000000",
    );
  });
});

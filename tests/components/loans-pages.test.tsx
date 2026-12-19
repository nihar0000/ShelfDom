/** Lending tracker screens (SPEC.md §2.3.15, FR-LOAN-01, 05, 06, E-7.4). */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Work } from "../../src/shared/schemas/books.ts";
import type { Copy } from "../../src/shared/schemas/library.ts";
import type { Loan } from "../../src/shared/schemas/loans.ts";
import { apiError, makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const WAIT = { timeout: 5000 };
const ME = makeMe();

const WORK: Work = {
  id: "wrk_01JEXAMPLE0000000000000001",
  title: "Dune",
  subtitle: null,
  authors: ["Frank Herbert"],
  firstPublishYear: 1965,
  cover: null,
  slug: "dune",
  description: null,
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
  locationHint: null,
  hiddenFromProfile: false,
  addedVia: "search",
  listedAt: null,
  createdAt: "2026-12-09T12:00:00.000Z",
  updatedAt: "2026-12-09T12:00:00.000Z",
  demandLevel: null,
  activeLoan: null,
};

const { email: _email, ...LENDER } = ME;
const LOAN: Loan = {
  id: "lon_01JEXAMPLE0000000000000001",
  copy: { id: COPY.id, work: WORK },
  role: "lender",
  lender: {
    id: LENDER.id,
    handle: LENDER.handle,
    displayName: LENDER.displayName,
    areaLabel: LENDER.areaLabel,
    memberSince: LENDER.memberSince,
    avatar: LENDER.avatar,
    rating: LENDER.rating,
    tradesCompleted: LENDER.tradesCompleted,
    crestTier: LENDER.crestTier,
  },
  borrower: { kind: "name", name: "Priya" },
  dueAt: "2026-12-01T17:00:00.000Z",
  note: null,
  status: "active",
  overdue: true,
  lentAt: "2026-11-20T12:00:00.000Z",
  returnedAt: null,
};

type Handler = Parameters<typeof stubApi>[1];
const member = (handler: Handler) => stubApi(ME, handler);
const page = (items: unknown[]) => ({ body: { items, nextCursor: null } });
const quiet = {
  wantedNearby: 0,
  wantedCanada: 0,
  views7d: 0,
  saves: 0,
  offersOpen: 0,
  level: "quiet",
};

describe("/loans", () => {
  it("FR-LOAN-06 E-7.4 lists lent books with Overdue as text, and marks one returned", async () => {
    const api = member((call) =>
      call.path.startsWith("/loans?role=lender&status=active")
        ? page([LOAN])
        : call.method === "POST" && call.path === `/loans/${LOAN.id}/return`
          ? { body: { ...LOAN, status: "returned", overdue: false } }
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute("/loans");
    expect(await screen.findByText("Lent to Priya", { exact: false }, WAIT)).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
    await user.click(screen.getByRole("button", { name: "Mark returned" }));
    await waitFor(() => expect(api.find("POST", `/loans/${LOAN.id}/return`)).toHaveLength(1), WAIT);
  });

  it("FR-LOAN-03 FR-LOAN-06 the Borrowed tab is read-only", async () => {
    member((call) =>
      call.path.startsWith("/loans?role=borrower")
        ? page([{ ...LOAN, role: "borrower", overdue: false }])
        : undefined,
    );
    renderRoute("/loans?tab=borrowed");
    expect(await screen.findByText(/Lent by @/, {}, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark returned" })).toBeNull();
  });

  it("FR-LOAN-06 an empty Lent out tab points to the library", async () => {
    member((call) => (call.path.startsWith("/loans?") ? page([]) : undefined));
    renderRoute("/loans");
    expect(await screen.findByText("No books lent out", {}, WAIT)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your library" })).toHaveAttribute(
      "href",
      "/library",
    );
  });
});

describe("/library/:copyId lending panel", () => {
  const detail = { ...COPY, openOffers: [], loanHistory: [] };

  it("FR-LOAN-01 E-7.3 lends to a member and shows an unknown handle on the field", async () => {
    const api = member((call) => {
      if (call.path === `/library/${COPY.id}`) return { body: detail };
      if (call.path === `/library/${COPY.id}/demand`) return { body: quiet };
      if (call.method === "POST" && call.path === "/loans") {
        return call.body && (call.body as { borrowerHandle?: string }).borrowerHandle === "ghost"
          ? apiError(404, "BORROWER_NOT_FOUND", "No member has that handle.")
          : { status: 201, body: LOAN };
      }
      return undefined;
    });
    const user = userEvent.setup();
    renderRoute(`/library/${COPY.id}`);
    await user.click(await screen.findByRole("button", { name: "Lend" }, WAIT));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    await user.click(within(dialog).getByRole("radio", { name: "A Shelfdom member" }));
    await user.type(within(dialog).getByLabelText(/Their Shelfdom handle/), "@ghost");
    await user.click(within(dialog).getByRole("button", { name: "Lend" }));
    expect(await within(dialog).findByText("No member has that handle.", {}, WAIT)).toBeVisible();
    expect(await axe(dialog)).toHaveNoViolations();

    const field = within(dialog).getByLabelText(/Their Shelfdom handle/);
    await user.clear(field);
    await user.type(field, "bram_books");
    await user.click(within(dialog).getByRole("button", { name: "Lend" }));
    await waitFor(() => expect(api.find("POST", "/loans")).toHaveLength(2), WAIT);
    expect(api.find("POST", "/loans")[1]?.body).toEqual({
      copyId: COPY.id,
      borrowerHandle: "bram_books",
    });
  });

  it("FR-LOAN-05 a lent copy shows its loan with Mark returned instead of Lend", async () => {
    member((call) =>
      call.path === `/library/${COPY.id}`
        ? { body: { ...detail, availability: "lent", loanHistory: [LOAN] } }
        : call.path === `/library/${COPY.id}/demand`
          ? { body: quiet }
          : undefined,
    );
    renderRoute(`/library/${COPY.id}`);
    expect(await screen.findByRole("button", { name: "Mark returned" }, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lend" })).toBeNull();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });
});

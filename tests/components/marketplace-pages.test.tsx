/**
 * M4 screens (SPEC.md §2.1, §5.5): explore, listing, offers, trades, messages,
 * notifications, profile and safety dialogs.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Work } from "../../src/shared/schemas/books.ts";
import type { Listing } from "../../src/shared/schemas/listings.ts";
import type { UserPublic } from "../../src/shared/schemas/me.ts";
import type { Conversation, Message } from "../../src/shared/schemas/messages.ts";
import type { Offer } from "../../src/shared/schemas/offers.ts";
import type { Trade } from "../../src/shared/schemas/trades.ts";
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

const SELLER: UserPublic = {
  id: "usr_01JEXAMPLE0000000000000009",
  handle: "bram_books",
  displayName: "Bram",
  areaLabel: "Annex area",
  memberSince: "2026-12-01T00:00:00.000Z",
  avatar: { kind: "crest", crestSeed: 7, photoUrl: null },
  rating: { average: 4.5, count: 2 },
  tradesCompleted: 2,
  crestTier: null,
};
const { email: _e, ...MY_PUBLIC } = ME;
const BUYER: UserPublic = {
  id: ME.id,
  handle: ME.handle,
  displayName: ME.displayName,
  areaLabel: ME.areaLabel,
  memberSince: ME.memberSince,
  avatar: ME.avatar,
  rating: ME.rating,
  tradesCompleted: ME.tradesCompleted,
  crestTier: ME.crestTier,
};
void MY_PUBLIC;

const LISTING: Listing = {
  copyId: "cpy_01JEXAMPLE0000000000000001",
  work: WORK,
  edition: null,
  kind: "for_sale",
  priceCents: 1200,
  currency: "CAD",
  condition: "good",
  sellerNotes: "Slight wear on the spine.",
  seller: SELLER,
  areaLabel: "Annex area",
  distanceKm: 3.2,
  listedAt: "2026-12-10T00:00:00.000Z",
  savedByMe: false,
  myOpenOfferId: null,
};

const OFFER: Offer = {
  id: "off_01JEXAMPLE0000000000000001",
  negotiationId: "off_01JEXAMPLE0000000000000001",
  round: 1,
  copy: { id: LISTING.copyId, work: WORK, condition: "good", askingPriceCents: 1200 },
  buyer: SELLER,
  seller: BUYER,
  proposerId: SELLER.id,
  recipientId: ME.id,
  kind: "cash",
  amountCents: 1000,
  currency: "CAD",
  swapCopy: null,
  message: "Would you take $10?",
  status: "pending",
  declineReason: null,
  expiresAt: "2026-12-20T00:00:00.000Z",
  createdAt: "2026-12-17T00:00:00.000Z",
  conversationId: "cnv_01JEXAMPLE0000000000000001",
  tradeId: null,
  canRespond: true,
  canWithdraw: false,
  countersRemaining: 2,
};

const TRADE: Trade = {
  id: "trd_01JEXAMPLE0000000000000001",
  offerId: OFFER.id,
  kind: "cash",
  amountCents: 1000,
  currency: "CAD",
  copy: OFFER.copy,
  swapCopy: null,
  seller: BUYER,
  buyer: SELLER,
  myRole: "seller",
  status: "arranging",
  sellerConfirmedAt: null,
  buyerConfirmedAt: null,
  acceptedAt: "2026-12-18T00:00:00.000Z",
  completedAt: null,
  cancelReason: null,
  conversationId: OFFER.conversationId,
  canConfirm: true,
  canCancel: true,
  canReview: false,
  myReview: null,
};

const CONVERSATION: Conversation = {
  id: "cnv_01JEXAMPLE0000000000000001",
  copy: { id: LISTING.copyId, work: WORK },
  counterpart: SELLER,
  myRole: "buyer",
  lastMessageAt: "2026-12-18T00:00:00.000Z",
  lastMessagePreview: "Still available?",
  unreadCount: 1,
  readOnly: false,
  activeOfferId: null,
  tradeId: null,
};

function message(id: string, body: string, mine: boolean): Message {
  return {
    id,
    conversationId: CONVERSATION.id,
    senderId: mine ? ME.id : SELLER.id,
    kind: "text",
    body,
    systemEvent: null,
    createdAt: "2026-12-18T00:00:00.000Z",
    mine,
  };
}

type Handler = Parameters<typeof stubApi>[1];
const member = (handler: Handler) => stubApi(ME, handler);
const page = (items: unknown[]) => ({ body: { items, nextCursor: null } });
const unread = (notifications: number, messages: number) => ({ body: { notifications, messages } });

describe("§2.1 /explore", () => {
  it("FR-LIST-01 FR-LIST-03 lists nearby books with price, condition and distance", async () => {
    member((call) => (call.path.startsWith("/listings?") ? page([LISTING]) : undefined));
    renderRoute("/explore");
    const card = await screen.findByRole("link", { name: /Dune/ }, WAIT);
    expect(card).toHaveAttribute("href", `/l/${LISTING.copyId}`);
    expect(within(card).getByText("$12.00")).toBeInTheDocument();
    expect(within(card).getByText(/3 km away|3\.2 km away|km away/)).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-LIST-02 visitors enter a postal code; only the FSA is sent", async () => {
    const api = stubApi(null, (call) =>
      call.path.startsWith("/listings?") ? page([LISTING]) : undefined,
    );
    const user = userEvent.setup();
    renderRoute("/explore");
    await user.type(await screen.findByLabelText(/Postal code/, {}, WAIT), "M5V 2T6");
    await user.click(screen.getByRole("button", { name: "Show books" }));
    await waitFor(
      () =>
        expect(
          api.calls.some((c) => c.path.startsWith("/listings?") && c.path.includes("fsa=M5V")),
        ).toBe(true),
      WAIT,
    );
    expect(api.calls.some((c) => c.path.includes("2T6"))).toBe(false);
  });

  it("FR-LIST-01 an empty search offers a wider radius", async () => {
    member((call) => (call.path.startsWith("/listings?") ? page([]) : undefined));
    renderRoute("/explore");
    expect(
      await screen.findByText("No books on offer within 25 km yet.", {}, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Widen to 50 km" })).toBeInTheDocument();
  });
});

describe("§2.1 /l/:copyId", () => {
  const detail = { ...LISTING, otherListings: [] };

  it("FR-OFF-01 a member makes a cash offer", async () => {
    const api = member((call) =>
      call.path.startsWith(`/listings/${LISTING.copyId}`)
        ? { body: detail }
        : call.path.startsWith("/library?")
          ? page([])
          : call.method === "POST" && call.path === "/offers"
            ? { status: 201, body: { ...OFFER, proposerId: ME.id, recipientId: SELLER.id } }
            : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/l/${LISTING.copyId}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dune" }, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText("Slight wear on the spine.")).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
    await user.click(screen.getByRole("button", { name: "Make an offer" }));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    await user.type(within(dialog).getByLabelText(/Your offer|Amount|offer/i), "10");
    await user.click(within(dialog).getByRole("button", { name: /Send/ }));
    await waitFor(() => expect(api.find("POST", "/offers")).toHaveLength(1), WAIT);
    expect(api.find("POST", "/offers")[0]?.body).toMatchObject({
      copyId: LISTING.copyId,
      kind: "cash",
      amountCents: 1000,
    });
  });

  it("FR-LIST-04 a sold book says it found a new home and is not indexed", async () => {
    member((call) =>
      call.path.startsWith(`/listings/${LISTING.copyId}`)
        ? apiError(410, "LISTING_GONE", "This book has found a new home.")
        : undefined,
    );
    renderRoute(`/l/${LISTING.copyId}`);
    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: "This book has found a new home." },
        WAIT,
      ),
    ).toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"][content="noindex"]')).not.toBeNull();
  });

  it("FR-LIST-02 visitors are asked to sign in to make an offer", async () => {
    stubApi(null, (call) =>
      call.path.startsWith(`/listings/${LISTING.copyId}`) ? { body: detail } : undefined,
    );
    renderRoute(`/l/${LISTING.copyId}`);
    expect(
      await screen.findByRole("link", { name: "Sign in to make an offer" }, WAIT),
    ).toHaveAttribute("href", `/login?next=${encodeURIComponent(`/l/${LISTING.copyId}`)}`);
  });

  it("FR-SAFE-01 a member reports a listing", async () => {
    const api = member((call) =>
      call.path.startsWith(`/listings/${LISTING.copyId}`)
        ? { body: detail }
        : call.method === "POST" && call.path === "/reports"
          ? { status: 201, body: {} }
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/l/${LISTING.copyId}`);
    await user.click(await screen.findByRole("button", { name: "Report" }, WAIT));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    await user.click(within(dialog).getAllByRole("radio")[0] as HTMLElement);
    await user.click(within(dialog).getByRole("button", { name: /Send report|Report/ }));
    await waitFor(() => expect(api.find("POST", "/reports")).toHaveLength(1), WAIT);
    expect(api.find("POST", "/reports")[0]?.body).toMatchObject({
      targetType: "copy",
      targetId: LISTING.copyId,
    });
  });
});

describe("§2.1 /offers", () => {
  it("FR-OFF-05 the Needs your reply tab lists incoming offers", async () => {
    member((call) => (call.path.startsWith("/offers?box=needs_reply") ? page([OFFER]) : undefined));
    renderRoute("/offers");
    const link = await screen.findByRole("link", { name: /Dune/ }, WAIT);
    expect(link).toHaveAttribute("href", `/offers/${OFFER.id}`);
    expect(screen.getByRole("tab", { name: "Needs your reply" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-OFF-06 accepting an offer opens the trade", async () => {
    const api = member((call) =>
      call.path === `/offers/${OFFER.id}`
        ? { body: { offer: OFFER, history: [OFFER] } }
        : call.path === `/offers/${OFFER.id}/accept`
          ? { body: { offer: { ...OFFER, status: "accepted" }, trade: TRADE } }
          : call.path === `/trades/${TRADE.id}`
            ? { body: TRADE }
            : undefined,
    );
    const user = userEvent.setup();
    const { router } = renderRoute(`/offers/${OFFER.id}`);
    await user.click(await screen.findByRole("button", { name: "Accept" }, WAIT));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    await user.click(within(dialog).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/trades/${TRADE.id}`), WAIT);
    expect(api.find("POST", `/offers/${OFFER.id}/accept`)).toHaveLength(1);
    expect(await screen.findByText("Before you meet", {}, WAIT)).toBeInTheDocument();
  });
});

describe("§2.1 /trades/:tradeId", () => {
  it("FR-TRD-02 the checklist confirms the trade with add-to-shelf", async () => {
    const api = member((call) =>
      call.path === `/trades/${TRADE.id}`
        ? { body: TRADE }
        : call.path === `/trades/${TRADE.id}/confirm`
          ? { body: { ...TRADE, sellerConfirmedAt: "2026-12-18T01:00:00.000Z", canConfirm: false } }
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/trades/${TRADE.id}`);
    expect(await screen.findByRole("img", { name: /accepted/i }, WAIT)).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
    await user.click(screen.getByRole("button", { name: "Confirm trade" }));
    await waitFor(
      () => expect(api.find("POST", `/trades/${TRADE.id}/confirm`)).toHaveLength(1),
      WAIT,
    );
    expect(api.find("POST", `/trades/${TRADE.id}/confirm`)[0]?.body).toEqual({ addToShelf: true });
  });
});

describe("§2.1 /messages", () => {
  it("FR-MSG-04 the inbox shows unread conversations", async () => {
    member((call) => (call.path.startsWith("/conversations?") ? page([CONVERSATION]) : undefined));
    renderRoute("/messages");
    const link = await screen.findByRole("link", { name: /bram_books/ }, WAIT);
    expect(link).toHaveAttribute("href", `/messages/${CONVERSATION.id}`);
    expect(within(link).getByText("1 unread")).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-MSG-06 FR-SAFE-06 a thread is a live log and warns about payment links", async () => {
    member((call) =>
      call.path === `/conversations/${CONVERSATION.id}`
        ? { body: CONVERSATION }
        : call.path.startsWith(`/conversations/${CONVERSATION.id}/messages`)
          ? {
              body: {
                items: [
                  message(
                    "msg_01JEXAMPLE0000000000000001",
                    "Pay the deposit at http://pay.example now",
                    false,
                  ),
                ],
                hasMoreBefore: false,
              },
            }
          : call.path === `/conversations/${CONVERSATION.id}/read`
            ? { status: 204 }
            : undefined,
    );
    renderRoute(`/messages/${CONVERSATION.id}`);
    const log = await screen.findByRole("log", {}, WAIT);
    expect(log).toHaveAttribute("aria-live", "polite");
    expect(within(log).getByText(/Be careful: this message mentions payment/)).toBeInTheDocument();
    expect(screen.getByText(/Meet in public. Never pay before/)).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-MSG-03 a failed send offers Retry with the same client ID", async () => {
    let attempts = 0;
    const api = member((call) => {
      if (call.path === `/conversations/${CONVERSATION.id}`) return { body: CONVERSATION };
      if (call.method === "POST" && call.path === `/conversations/${CONVERSATION.id}/messages`) {
        attempts += 1;
        return attempts === 1
          ? apiError(500, "INTERNAL", "Something went wrong.")
          : { status: 201, body: message("msg_01JEXAMPLE0000000000000002", "Hello", true) };
      }
      if (call.path.startsWith(`/conversations/${CONVERSATION.id}/messages`))
        return { body: { items: [], hasMoreBefore: false } };
      return undefined;
    });
    const user = userEvent.setup();
    renderRoute(`/messages/${CONVERSATION.id}`);
    await user.type(await screen.findByLabelText("Message", {}, WAIT), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.click(await screen.findByRole("button", { name: "Retry" }, WAIT));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry" })).toBeNull(), WAIT);
    const posts = api.find("POST", `/conversations/${CONVERSATION.id}/messages`);
    expect(posts).toHaveLength(2);
    const [first, second] = posts.map((p) => (p.body as { clientId: string }).clientId);
    expect(first).toBe(second);
  });
});

describe("§2.1 notifications", () => {
  it("FR-NOTIF-01 the bell announces the unread count", async () => {
    member((call) =>
      call.path === "/notifications/unread-count"
        ? unread(3, 1)
        : call.path.startsWith("/notifications?")
          ? page([])
          : undefined,
    );
    renderRoute("/notifications");
    expect(
      await screen.findByRole("link", { name: "Notifications, 3 unread" }, WAIT),
    ).toHaveAttribute("href", "/notifications");
  });
});

describe("§2.1 /u/:handle", () => {
  it("FR-SAFE-03 a member blocks another from their profile", async () => {
    const api = member((call) =>
      call.path === `/users/${SELLER.handle}`
        ? {
            body: {
              user: { ...SELLER, crestTier: "knight" },
              bio: null,
              listings: [LISTING],
              shelfPreview: [WORK],
              reviews: [],
              isBlockedByMe: false,
            },
          }
        : call.method === "POST" && call.path === "/blocks"
          ? { status: 204 }
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/u/${SELLER.handle}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Bram" }, WAIT),
    ).toBeInTheDocument();
    // FR-CREST-09: the tier shows on a visible profile.
    expect(screen.getByText("Knight of the Crest")).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
    await user.click(screen.getByRole("button", { name: "Block" }));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    await user.click(within(dialog).getByRole("button", { name: /Block/ }));
    await waitFor(() => expect(api.find("POST", "/blocks")).toHaveLength(1), WAIT);
    expect(api.find("POST", "/blocks")[0]?.body).toEqual({ handle: SELLER.handle });
  });
});

describe("§2.1 /wanted/:wantedId", () => {
  const ENTRY = {
    id: "wnt_01JEXAMPLE0000000000000001",
    work: WORK,
    maxPriceCents: null,
    radiusKm: 25,
    note: null,
    alertMode: "instant",
    matchCount: 0,
    createdAt: "2026-12-10T00:00:00.000Z",
  };

  it("§4.7.9 FR-WANT-06 an active entry shows its settings and nearby copies", async () => {
    member((call) =>
      call.path === `/wanted/${ENTRY.id}`
        ? { body: { ...ENTRY, status: "active", matchCount: 1 } }
        : call.path.startsWith(`/wanted/${ENTRY.id}/matches`)
          ? page([LISTING])
          : undefined,
    );
    renderRoute(`/wanted/${ENTRY.id}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dune" }, WAIT),
    ).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Dune.*\$12\.00/s }, WAIT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("§4.7.9 a fulfilled entry still opens, without editing or matches", async () => {
    const api = member((call) =>
      call.path === `/wanted/${ENTRY.id}` ? { body: { ...ENTRY, status: "fulfilled" } } : undefined,
    );
    renderRoute(`/wanted/${ENTRY.id}`);
    expect(await screen.findByText(/You found this book/, {}, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(api.calls.some((c) => c.path.includes("/matches"))).toBe(false);
  });
});

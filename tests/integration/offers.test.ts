/**
 * Offers and negotiations (SPEC.md §4.7.11, FR-OFF, §2.5, E-6.x; M4
 * acceptance criterion 2, including the concurrent-accept test).
 */
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Message, MessagesPage } from "../../src/shared/schemas/messages.ts";
import type { Offer, OfferDetail } from "../../src/shared/schemas/offers.ts";
import type { Trade } from "../../src/shared/schemas/trades.ts";
import { copies, notifications, offers, trades } from "../../src/worker/db/schema.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import { expireOffers } from "../../src/worker/services/marketplace/offers.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";
import {
  type Actor,
  errorCode,
  marketplaceApp,
  seedBlock,
  seedCopy,
} from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const HOUR = 3_600_000;

async function setup() {
  const app = marketplaceApp();
  const seller = await app.actor();
  const buyer = await app.actor();
  const workId = await seedWork("Offer Book", "O Author");
  const copy = await seedCopy(seller.user, workId);
  return { ...app, seller, buyer, workId, copy };
}

function offer(actor: Actor, body: Record<string, unknown>) {
  return actor.req("/api/v1/offers", { method: "POST", body });
}
function act(actor: Actor, offerId: string, action: string, body?: unknown) {
  return actor.req(`/api/v1/offers/${offerId}/${action}`, {
    method: "POST",
    ...(body === undefined ? {} : { body }),
  });
}
async function cashOffer(actor: Actor, copyId: string, amountCents = 800): Promise<Offer> {
  const res = await offer(actor, { copyId, kind: "cash", amountCents });
  expect(res.status).toBe(201);
  return res.json<Offer>();
}
async function notificationTypes(userId: string) {
  const rows = await db.select().from(notifications).where(eq(notifications.userId, userId));
  return rows.map((row) => row.type);
}

describe("POST /offers", () => {
  it("FR-OFF-01 FR-MSG-06 creates a cash offer, its conversation and a seller notification", async () => {
    const { seller, buyer, copy, sent } = await setup();
    const created = await cashOffer(buyer, copy.id, 750);
    expect(created).toMatchObject({
      round: 1,
      kind: "cash",
      amountCents: 750,
      status: "pending",
      proposerId: buyer.user.id,
      recipientId: seller.user.id,
      canWithdraw: true,
      canRespond: false,
      countersRemaining: 3,
    });
    expect(Date.parse(created.expiresAt) - T0).toBe(72 * HOUR);
    expect(await notificationTypes(seller.user.id)).toEqual(["offer_received"]);
    expect(sent.some((job) => job.type === "push.send" && job.userId === seller.user.id)).toBe(
      true,
    );
    const page = await (
      await seller.req(`/api/v1/conversations/${created.conversationId}/messages`)
    ).json<MessagesPage>();
    expect(page.items.map((m: Message) => [m.kind, m.systemEvent])).toEqual([
      ["system", "offer_created"],
    ]);
  });

  it("FR-OFF-02 E-6.11 E-6.12 rejects own copies, duplicates, blocked members and bad swaps", async () => {
    const { seller, buyer, copy, workId } = await setup();
    expect(
      await errorCode(await offer(seller, { copyId: copy.id, kind: "cash", amountCents: 500 })),
    ).toBe("CANNOT_OFFER_OWN_COPY");
    await cashOffer(buyer, copy.id);
    expect(
      await errorCode(await offer(buyer, { copyId: copy.id, kind: "cash", amountCents: 900 })),
    ).toBe("OFFER_ALREADY_OPEN");

    const other = await setup();
    await seedBlock(other.seller.user.id, other.buyer.user.id);
    const blocked = await offer(other.buyer, {
      copyId: other.copy.id,
      kind: "cash",
      amountCents: 500,
    });
    expect(blocked.status).toBe(403);
    expect(await errorCode(blocked)).toBe("BLOCKED");

    const notMine = await seedCopy(seller.user, workId, { visibility: "private" });
    const third = await setup();
    expect(
      await errorCode(
        await offer(third.buyer, { copyId: third.copy.id, kind: "swap", swapCopyId: notMine.id }),
      ),
    ).toBe("SWAP_COPY_INVALID");
    const privateCopy = await seedCopy(seller.user, workId, { visibility: "private" });
    expect(
      await errorCode(
        await offer(buyer, { copyId: privateCopy.id, kind: "cash", amountCents: 500 }),
      ),
    ).toBe("LISTING_NOT_FOUND");
    const invalid = await offer(buyer, { copyId: copy.id, kind: "cash", amountCents: 50 });
    expect(invalid.status).toBe(400);
  });

  it("FR-OFF-12 limits accounts under 24 hours old to 5 new negotiations a day", async () => {
    const { actor, seller, workId } = await setup();
    const fresh = await actor({ createdAt: T0 - HOUR });
    for (let i = 0; i < 5; i++) {
      const listing = await seedCopy(seller.user, workId);
      await cashOffer(fresh, listing.id);
    }
    const sixth = await seedCopy(seller.user, workId);
    const res = await offer(fresh, { copyId: sixth.id, kind: "cash", amountCents: 500 });
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe("NEW_ACCOUNT_LIMIT");
  });

  it("FR-OFF-04 caps open negotiations at 20 per buyer", async () => {
    const { buyer, seller, workId } = await setup();
    for (let i = 0; i < 20; i++) {
      const listing = await seedCopy(seller.user, workId);
      await cashOffer(buyer, listing.id);
    }
    const extra = await seedCopy(seller.user, workId);
    expect(
      await errorCode(await offer(buyer, { copyId: extra.id, kind: "cash", amountCents: 500 })),
    ).toBe("OFFER_LIMIT");
  });
});

describe("counter, decline and withdraw", () => {
  it("FR-OFF-06 FR-OFF-07 alternates counters up to round 4, then refuses another", async () => {
    const { seller, buyer, copy } = await setup();
    const first = await cashOffer(buyer, copy.id, 600);
    expect(await errorCode(await act(seller, first.id, "counter", { amountCents: 600 }))).toBe(
      "AMOUNT_UNCHANGED",
    );
    const r2res = await act(seller, first.id, "counter", { amountCents: 900 });
    expect(r2res.status).toBe(201);
    const r2 = await r2res.json<Offer>();
    expect(r2).toMatchObject({ round: 2, proposerId: seller.user.id, recipientId: buyer.user.id });
    expect(await notificationTypes(buyer.user.id)).toContain("offer_countered");
    // Round 1 is closed now; only round 2's recipient (the buyer) can respond.
    expect(await errorCode(await act(seller, first.id, "accept"))).toBe("OFFER_NOT_PENDING");
    expect(await errorCode(await act(seller, r2.id, "accept"))).toBe("NOT_RECIPIENT");
    const r3 = await (await act(buyer, r2.id, "counter", { amountCents: 750 })).json<Offer>();
    const r4 = await (await act(seller, r3.id, "counter", { amountCents: 800 })).json<Offer>();
    expect(r4.round).toBe(4);
    expect(r4.countersRemaining).toBe(0);
    expect(await errorCode(await act(buyer, r4.id, "counter", { amountCents: 780 }))).toBe(
      "OFFER_COUNTER_LIMIT",
    );
    const detail = await (await buyer.req(`/api/v1/offers/${r4.id}`)).json<OfferDetail>();
    expect(detail.history.map((o) => [o.round, o.status])).toEqual([
      [1, "countered"],
      [2, "countered"],
      [3, "countered"],
      [4, "pending"],
    ]);
  });

  it("FR-OFF-08 refuses to counter a swap", async () => {
    const { seller, buyer, copy, workId } = await setup();
    const mine = await seedCopy(buyer.user, workId, { visibility: "private" });
    const res = await offer(buyer, { copyId: copy.id, kind: "swap", swapCopyId: mine.id });
    expect(res.status).toBe(201);
    const swap = await res.json<Offer>();
    expect(swap.countersRemaining).toBe(0);
    expect(await errorCode(await act(seller, swap.id, "counter", { amountCents: 500 }))).toBe(
      "SWAP_NOT_COUNTERABLE",
    );
  });

  it("FR-OFF-05 FR-OFF-09 E-6.3 declines with a reason and only the proposer withdraws", async () => {
    const { seller, buyer, copy, actor } = await setup();
    const first = await cashOffer(buyer, copy.id);
    expect(await errorCode(await act(seller, first.id, "withdraw"))).toBe("NOT_PROPOSER");
    const withdrawn = await (await act(buyer, first.id, "withdraw")).json<Offer>();
    expect(withdrawn.status).toBe("withdrawn");
    expect(await errorCode(await act(buyer, first.id, "withdraw"))).toBe("OFFER_NOT_PENDING");

    const other = await actor();
    const second = await cashOffer(other, copy.id);
    expect(await errorCode(await act(other, second.id, "decline"))).toBe("NOT_RECIPIENT");
    const declined = await (
      await act(seller, second.id, "decline", { reason: "too_low" })
    ).json<Offer>();
    expect(declined).toMatchObject({ status: "declined", declineReason: "too_low" });
    expect(await notificationTypes(other.user.id)).toEqual(["offer_declined"]);
  });

  it("FR-OFF-11 lists the needs-reply, sent and closed boxes", async () => {
    const { seller, buyer, copy } = await setup();
    const open = await cashOffer(buyer, copy.id);
    const box = async (actor: Actor, name: string) =>
      (await (await actor.req(`/api/v1/offers?box=${name}`)).json<Page<Offer>>()).items.map(
        (o) => o.id,
      );
    expect(await box(seller, "needs_reply")).toEqual([open.id]);
    expect(await box(buyer, "sent")).toEqual([open.id]);
    expect(await box(buyer, "needs_reply")).toEqual([]);
    await act(buyer, open.id, "withdraw");
    expect(await box(seller, "closed")).toEqual([open.id]);
  });
});

describe("POST /offers/:id/accept", () => {
  it("FR-OFF-10 E-6.4 creates the trade, reserves the copy and supersedes other offers", async () => {
    const { seller, buyer, copy, actor, workId } = await setup();
    const other = await actor();
    const winning = await cashOffer(buyer, copy.id, 900);
    const losing = await cashOffer(other, copy.id, 700);
    // The seller has also offered this same copy as a swap for someone else's listing.
    const swapper = await actor();
    const swapperListing = await seedCopy(swapper.user, workId);
    const swapWithIt = await offer(seller, {
      copyId: swapperListing.id,
      kind: "swap",
      swapCopyId: copy.id,
    });
    expect(swapWithIt.status).toBe(201);
    const swapOffer = await swapWithIt.json<Offer>();

    const res = await act(seller, winning.id, "accept");
    expect(res.status).toBe(200);
    const { offer: accepted, trade } = await res.json<{ offer: Offer; trade: Trade }>();
    expect(accepted).toMatchObject({ status: "accepted", tradeId: trade.id });
    expect(trade).toMatchObject({
      status: "arranging",
      amountCents: 900,
      myRole: "seller",
      canConfirm: true,
    });
    const copyRow = await db.select().from(copies).where(eq(copies.id, copy.id)).get();
    expect(copyRow?.availability).toBe("reserved");
    const rows = await db.select().from(offers).where(eq(offers.copyId, copy.id));
    expect(rows.find((r) => r.id === losing.id)?.status).toBe("superseded");
    const swapRow = await db.select().from(offers).where(eq(offers.id, swapOffer.id)).get();
    expect(swapRow).toMatchObject({ status: "declined", declineReason: "unavailable" });
    expect(await notificationTypes(buyer.user.id)).toEqual(["offer_accepted"]);
    expect(await notificationTypes(other.user.id)).toEqual(["offer_superseded"]);
    expect(await notificationTypes(swapper.user.id)).toContain("offer_declined");
  });

  it("FR-OFF-10 concurrent accepts of two offers on one copy create exactly one trade", async () => {
    const { seller, buyer, copy, actor } = await setup();
    const other = await actor();
    const a = await cashOffer(buyer, copy.id, 900);
    const b = await cashOffer(other, copy.id, 950);
    const results = await Promise.all([
      act(seller, a.id, "accept"),
      act(seller, b.id, "accept"),
      act(seller, a.id, "accept"),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409]);
    const tradeRows = await db.select().from(trades).where(eq(trades.copyId, copy.id));
    expect(tradeRows).toHaveLength(1);
    const accepted = await db
      .select()
      .from(offers)
      .where(and(eq(offers.copyId, copy.id), eq(offers.status, "accepted")));
    expect(accepted).toHaveLength(1);
    expect(accepted[0]?.id).toBe(tradeRows[0]?.offerId);
    const winnerBuyer = tradeRows[0]?.buyerId;
    const loser = winnerBuyer === buyer.user.id ? other : buyer;
    expect(await notificationTypes(loser.user.id)).toEqual(["offer_superseded"]);
  });

  it("FR-OFF-10 refuses an expired offer and a copy that is no longer available", async () => {
    const { seller, buyer, copy, clock } = await setup();
    const first = await cashOffer(buyer, copy.id);
    clock.advance(73 * HOUR);
    expect(await errorCode(await act(seller, first.id, "accept"))).toBe("OFFER_NOT_PENDING");

    const second = await setup();
    const pending = await cashOffer(second.buyer, second.copy.id);
    await db.update(copies).set({ visibility: "private" }).where(eq(copies.id, second.copy.id));
    expect(await errorCode(await act(second.seller, pending.id, "accept"))).toBe(
      "COPY_UNAVAILABLE",
    );
  });
});

describe("closing offers", () => {
  it("E-6.1 expires pending offers after 72 hours with in-app notifications only", async () => {
    const { seller, buyer, copy } = await setup();
    const first = await cashOffer(buyer, copy.id);
    const status = async () =>
      (await db.select().from(offers).where(eq(offers.id, first.id)).get())?.status;
    await expireOffers(db, T0 + 71 * HOUR);
    expect(await status()).toBe("pending");
    expect(await expireOffers(db, T0 + 72 * HOUR)).toBeGreaterThanOrEqual(1);
    const row = await db.select().from(offers).where(eq(offers.id, first.id)).get();
    expect(row?.status).toBe("expired");
    expect(await notificationTypes(buyer.user.id)).toEqual(["offer_expired"]);
    expect((await notificationTypes(seller.user.id)).sort()).toEqual([
      "offer_expired",
      "offer_received",
    ]);
  });

  it("E-6.6 E-6.10 removing or hiding a copy declines its offers as unavailable", async () => {
    const { seller, buyer, copy, workId, actor } = await setup();
    const first = await cashOffer(buyer, copy.id);
    const removed = await seller.req(`/api/v1/library/${copy.id}`, { method: "DELETE" });
    expect(removed.status).toBe(204);
    const row = await db.select().from(offers).where(eq(offers.id, first.id)).get();
    expect(row).toMatchObject({ status: "declined", declineReason: "unavailable" });
    expect(await notificationTypes(buyer.user.id)).toEqual(["offer_declined"]);

    const listing = await seedCopy(seller.user, workId);
    const other = await actor();
    const second = await cashOffer(other, listing.id);
    const hidden = await seller.req(`/api/v1/library/${listing.id}`, {
      method: "PATCH",
      body: { visibility: "private" },
    });
    expect(hidden.status).toBe(200);
    const hiddenRow = await db.select().from(offers).where(eq(offers.id, second.id)).get();
    expect(hiddenRow?.status).toBe("declined");
  });

  it("FR-LIB-03 copy detail lists open offers for the owner", async () => {
    const { seller, buyer, copy } = await setup();
    const first = await cashOffer(buyer, copy.id);
    const detail = await (await seller.req(`/api/v1/library/${copy.id}`)).json<{
      openOffers: Offer[];
    }>();
    expect(detail.openOffers.map((o) => [o.id, o.canRespond])).toEqual([[first.id, true]]);
  });
});

describe("access", () => {
  it("§4.7.11 offers are visible only to their participants", async () => {
    const { buyer, copy } = await setup();
    const first = await cashOffer(buyer, copy.id);
    const clock = testClock();
    const stranger = await seedUser("member");
    const res = await testApp(clock)(`/api/v1/offers/${first.id}`, {
      cookie: await sessionFor(stranger),
    });
    expect(res.status).toBe(404);
  });
});

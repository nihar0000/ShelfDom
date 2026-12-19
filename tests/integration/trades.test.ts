/**
 * Trades and reviews (SPEC.md §4.7.12, FR-TRD-01 to 06, FR-WANT-07,
 * E-6.7 to E-6.9, §4.8 morning housekeeping; M4 acceptance criterion 2).
 */
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import type { Offer } from "../../src/shared/schemas/offers.ts";
import type { Review, Trade } from "../../src/shared/schemas/trades.ts";
import {
  conversations,
  copies,
  notifications,
  trades,
  userStats,
  wantedItems,
} from "../../src/worker/db/schema.ts";
import { tradeHousekeeping } from "../../src/worker/services/marketplace/trades.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, T0 } from "./helpers.ts";
import { type Actor, errorCode, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A seller, a buyer and an accepted cash (or swap) offer, so a trade is `arranging`. */
async function arranged(kind: "cash" | "swap" = "cash") {
  const app = marketplaceApp();
  const seller = await app.actor();
  const buyer = await app.actor();
  const workId = await seedWork("Trade Book", "T Author");
  const copy = await seedCopy(seller.user, workId);
  const swapWorkId = await seedWork("Swap Book", "S Author");
  const swapCopy =
    kind === "swap" ? await seedCopy(buyer.user, swapWorkId, { visibility: "private" }) : null;
  const created = await buyer.req("/api/v1/offers", {
    method: "POST",
    body:
      kind === "cash"
        ? { copyId: copy.id, kind, amountCents: 900 }
        : { copyId: copy.id, kind, swapCopyId: swapCopy?.id },
  });
  const offer = await created.json<Offer>();
  const accepted = await seller.req(`/api/v1/offers/${offer.id}/accept`, { method: "POST" });
  const { trade } = await accepted.json<{ trade: Trade }>();
  return { ...app, seller, buyer, workId, swapWorkId, copy, swapCopy, trade };
}

function confirm(actor: Actor, tradeId: string, addToShelf = true) {
  return actor.req(`/api/v1/trades/${tradeId}/confirm`, {
    method: "POST",
    body: { addToShelf },
  });
}
async function tradeRow(id: string) {
  const row = await db.select().from(trades).where(eq(trades.id, id)).get();
  if (!row) throw new Error("trade missing");
  return row;
}
async function copyRow(id: string) {
  return db.select().from(copies).where(eq(copies.id, id)).get();
}
async function receivedCopies(ownerId: string, workId: string) {
  return db
    .select()
    .from(copies)
    .where(
      and(eq(copies.ownerId, ownerId), eq(copies.workId, workId), eq(copies.addedVia, "trade")),
    );
}
async function notificationTypes(userId: string) {
  const rows = await db.select().from(notifications).where(eq(notifications.userId, userId));
  return rows.map((row) => row.type);
}

describe("confirm", () => {
  it("FR-TRD-02 FR-TRD-03 FR-WANT-07 completes once both confirm", async () => {
    const { seller, buyer, trade, copy, workId, clock } = await arranged();
    // The buyer wanted this book; completion fulfils the entry.
    await db.insert(wantedItems).values({
      id: newId("wnt", T0),
      userId: buyer.user.id,
      workId,
      radiusKm: 25,
      alertMode: "instant",
      status: "active",
      createdAt: T0,
      updatedAt: T0,
    });
    const first = await (await confirm(seller, trade.id)).json<Trade>();
    expect(first).toMatchObject({ status: "arranging", canConfirm: false });
    expect(first.sellerConfirmedAt).not.toBeNull();
    // A repeated confirmation is harmless.
    expect((await confirm(seller, trade.id)).status).toBe(200);

    clock.advance(HOUR);
    const done = await (await confirm(buyer, trade.id)).json<Trade>();
    expect(done).toMatchObject({ status: "completed", canReview: true });
    expect((await copyRow(copy.id))?.availability).toBe("sold");
    const received = await receivedCopies(buyer.user.id, workId);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ visibility: "private", availability: "available" });
    const wanted = await db
      .select()
      .from(wantedItems)
      .where(and(eq(wantedItems.userId, buyer.user.id), eq(wantedItems.workId, workId)))
      .get();
    expect(wanted?.status).toBe("fulfilled");
    for (const id of [seller.user.id, buyer.user.id]) {
      const stat = await db.select().from(userStats).where(eq(userStats.userId, id)).get();
      expect(stat?.tradesCompleted).toBe(1);
      expect(await notificationTypes(id)).toContain("trade_completed");
    }
    const conv = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, trade.conversationId ?? ""))
      .get();
    expect(conv?.closedAt).toBe(T0 + HOUR + 30 * DAY);
    expect(await errorCode(await confirm(buyer, trade.id))).toBe("TRADE_NOT_ARRANGING");
  });

  it("FR-TRD-03 respects addToShelf and completes swaps in both directions", async () => {
    const { seller, buyer, trade, copy, swapCopy, workId, swapWorkId } = await arranged("swap");
    expect((await copyRow(swapCopy?.id ?? ""))?.availability).toBe("reserved");
    await confirm(seller, trade.id, true);
    await confirm(buyer, trade.id, false);
    expect((await copyRow(copy.id))?.availability).toBe("traded");
    expect((await copyRow(swapCopy?.id ?? ""))?.availability).toBe("traded");
    expect(await receivedCopies(buyer.user.id, workId)).toHaveLength(0);
    expect(await receivedCopies(seller.user.id, swapWorkId)).toHaveLength(1);
  });

  it("FR-TRD-03 concurrent final confirmations complete the trade once", async () => {
    const { seller, buyer, trade, workId } = await arranged();
    await Promise.all([confirm(seller, trade.id), confirm(buyer, trade.id)]);
    expect((await tradeRow(trade.id)).status).toBe("completed");
    expect(await receivedCopies(buyer.user.id, workId)).toHaveLength(1);
    const stat = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, seller.user.id))
      .get();
    expect(stat?.tradesCompleted).toBe(1);
  });
});

describe("cancel", () => {
  it("FR-TRD-04 E-6.7 releases the copy and notifies the other party", async () => {
    const { seller, buyer, trade, copy } = await arranged();
    const res = await buyer.req(`/api/v1/trades/${trade.id}/cancel`, {
      method: "POST",
      body: { reason: "changed_mind", note: "Sorry" },
    });
    expect(res.status).toBe(200);
    expect(await res.json<Trade>()).toMatchObject({
      status: "cancelled",
      cancelReason: "changed_mind",
      canCancel: false,
    });
    expect((await copyRow(copy.id))?.availability).toBe("available");
    expect(await notificationTypes(seller.user.id)).toContain("trade_cancelled");
    expect(await errorCode(await confirm(seller, trade.id))).toBe("TRADE_NOT_ARRANGING");
    const again = await buyer.req(`/api/v1/trades/${trade.id}/cancel`, {
      method: "POST",
      body: { reason: "changed_mind" },
    });
    expect(await errorCode(again)).toBe("TRADE_NOT_ARRANGING");
  });

  it("§4.7.12 lists trades by status for participants only", async () => {
    const { seller, buyer, trade, actor } = await arranged();
    const ids = async (who: Actor, status: string) =>
      (
        await (await who.req(`/api/v1/trades?status=${status}`)).json<{ items: Trade[] }>()
      ).items.map((t) => t.id);
    expect(await ids(seller, "arranging")).toEqual([trade.id]);
    expect(await ids(buyer, "arranging")).toEqual([trade.id]);
    const stranger = await actor();
    expect(await ids(stranger, "arranging")).toEqual([]);
    expect((await stranger.req(`/api/v1/trades/${trade.id}`)).status).toBe(404);
  });
});

describe("morning housekeeping", () => {
  it("E-6.8 reminds at 3 and 7 days, then auto-completes at 14 days", async () => {
    const { seller, buyer, trade, queue } = await arranged();
    await confirm(seller, trade.id);
    const remindersFor = async () =>
      (await notificationTypes(buyer.user.id)).filter((t) => t === "trade_confirm_reminder").length;
    await tradeHousekeeping(db, queue, T0 + 2 * DAY);
    expect(await remindersFor()).toBe(0);
    await tradeHousekeeping(db, queue, T0 + 3 * DAY);
    expect(await remindersFor()).toBe(1);
    await tradeHousekeeping(db, queue, T0 + 4 * DAY);
    expect(await remindersFor()).toBe(1);
    await tradeHousekeeping(db, queue, T0 + 7 * DAY);
    expect(await remindersFor()).toBe(2);
    await tradeHousekeeping(db, queue, T0 + 14 * DAY);
    expect((await tradeRow(trade.id)).status).toBe("completed");
  });

  it("E-6.9 closes trades nobody confirmed within 30 days and releases the copy", async () => {
    const { seller, trade, copy, queue } = await arranged();
    await tradeHousekeeping(db, queue, T0 + 29 * DAY);
    expect((await tradeRow(trade.id)).status).toBe("arranging");
    await tradeHousekeeping(db, queue, T0 + 30 * DAY);
    expect((await tradeRow(trade.id)).status).toBe("unconfirmed");
    expect((await copyRow(copy.id))?.availability).toBe("available");
    expect(await notificationTypes(seller.user.id)).toContain("trade_unconfirmed");
  });
});

describe("reviews", () => {
  async function completed() {
    const setup = await arranged();
    await confirm(setup.seller, setup.trade.id);
    await confirm(setup.buyer, setup.trade.id);
    return setup;
  }
  const review = (who: Actor, tradeId: string, body: unknown) =>
    who.req(`/api/v1/trades/${tradeId}/review`, { method: "POST", body });

  it("FR-TRD-06 allows one review per party after completion and updates the rating", async () => {
    const early = await arranged();
    expect(await errorCode(await review(early.buyer, early.trade.id, { rating: 5 }))).toBe(
      "REVIEW_NOT_ALLOWED",
    );

    const { seller, buyer, trade } = await completed();
    const res = await review(buyer, trade.id, { rating: 4, comment: "Lovely copy" });
    expect(res.status).toBe(201);
    const created = await res.json<Review>();
    expect(created).toMatchObject({ rating: 4, comment: "Lovely copy" });
    expect(created.editableUntil).not.toBeNull();
    expect(await errorCode(await review(buyer, trade.id, { rating: 3 }))).toBe("REVIEW_EXISTS");
    await review(seller, trade.id, { rating: 5 });
    const stat = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, seller.user.id))
      .get();
    expect(stat).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
    expect(await notificationTypes(seller.user.id)).toContain("review_received");
    const mine = await (await buyer.req(`/api/v1/trades/${trade.id}`)).json<Trade>();
    expect(mine).toMatchObject({ canReview: false, myReview: { id: created.id } });
  });

  it("FR-TRD-06 lets the author edit or delete within 48 hours only", async () => {
    const { seller, buyer, trade, clock } = await completed();
    const created = await (await review(buyer, trade.id, { rating: 2 })).json<Review>();
    const edit = (body: unknown) =>
      buyer.req(`/api/v1/reviews/${created.id}`, { method: "PATCH", body });
    expect(
      (await seller.req(`/api/v1/reviews/${created.id}`, { method: "PATCH", body: { rating: 5 } }))
        .status,
    ).toBe(403);
    const edited = await edit({ rating: 3, comment: null });
    expect(edited.status).toBe(200);
    const stat = await db
      .select()
      .from(userStats)
      .where(eq(userStats.userId, seller.user.id))
      .get();
    expect(stat?.ratingAvg).toBe(3);
    clock.advance(49 * HOUR);
    expect(await errorCode(await edit({ rating: 4 }))).toBe("REVIEW_EDIT_WINDOW_CLOSED");
    expect(
      await errorCode(await buyer.req(`/api/v1/reviews/${created.id}`, { method: "DELETE" })),
    ).toBe("REVIEW_EDIT_WINDOW_CLOSED");
  });

  it("FR-TRD-06 closes the review window 30 days after completion", async () => {
    const { buyer, trade } = await completed();
    // Backdated rather than advancing the clock, which would also expire the session.
    await db
      .update(trades)
      .set({ completedAt: T0 - 30 * DAY })
      .where(eq(trades.id, trade.id));
    expect(await errorCode(await review(buyer, trade.id, { rating: 5 }))).toBe(
      "REVIEW_NOT_ALLOWED",
    );
  });
});

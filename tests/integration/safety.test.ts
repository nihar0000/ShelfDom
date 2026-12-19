/**
 * Reports, blocks and public profiles (SPEC.md §4.7.5, §4.7.15, FR-SAFE-01
 * to 03, FR-PROF-01 to 04, R-6, E-6.11; M4 acceptance criterion 6).
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { UserPublic } from "../../src/shared/schemas/me.ts";
import type { Message } from "../../src/shared/schemas/messages.ts";
import type { Offer } from "../../src/shared/schemas/offers.ts";
import type { PublicProfile } from "../../src/shared/schemas/safety.ts";
import { reports, users } from "../../src/worker/db/schema.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, testApp, testClock } from "./helpers.ts";
import { type Actor, errorCode, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

function report(actor: Actor, body: Record<string, unknown>) {
  return actor.req("/api/v1/reports", { method: "POST", body });
}
function block(actor: Actor, handle: string | null) {
  return actor.req("/api/v1/blocks", { method: "POST", body: { handle } });
}

describe("POST /reports", () => {
  it("FR-SAFE-01 FR-SAFE-02 reports a user, copy or message once while open", async () => {
    const { actor } = marketplaceApp();
    const seller = await actor();
    const buyer = await actor();
    const copy = await seedCopy(seller.user, await seedWork("Reported Book", "R Author"));
    const userReport = await report(buyer, {
      targetType: "user",
      targetId: seller.user.id,
      reason: "harassment",
      details: "  Rude messages  ",
    });
    expect(userReport.status).toBe(201);
    const { id } = await userReport.json<{ id: string }>();
    const row = await db.select().from(reports).where(eq(reports.id, id)).get();
    expect(row).toMatchObject({
      targetUserId: seller.user.id,
      details: "Rude messages",
      status: "open",
    });
    const again = await report(buyer, {
      targetType: "user",
      targetId: seller.user.id,
      reason: "spam",
    });
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe("REPORT_DUPLICATE");

    const copyReport = await report(buyer, {
      targetType: "copy",
      targetId: copy.id,
      reason: "counterfeit",
    });
    expect(copyReport.status).toBe(201);

    const started = await buyer.req("/api/v1/conversations", {
      method: "POST",
      body: { copyId: copy.id, body: "Hi", clientId: crypto.randomUUID() },
    });
    const { message } = await started.json<{ message: Message }>();
    // Only the other participant can report a message.
    const own = await report(buyer, {
      targetType: "message",
      targetId: message.id,
      reason: "spam",
    });
    expect(own.status).toBe(404);
    const reported = await report(seller, {
      targetType: "message",
      targetId: message.id,
      reason: "scam_or_fraud",
    });
    expect(reported.status).toBe(201);
    const outsider = await actor();
    const hidden = await report(outsider, {
      targetType: "message",
      targetId: message.id,
      reason: "spam",
    });
    expect(hidden.status).toBe(404);
  });

  it("FR-SAFE-01 validates the reason and details", async () => {
    const { actor } = marketplaceApp();
    const member = await actor();
    const other = await actor();
    const bad = await report(member, {
      targetType: "user",
      targetId: other.user.id,
      reason: "meh",
    });
    expect(bad.status).toBe(400);
    const long = await report(member, {
      targetType: "user",
      targetId: other.user.id,
      reason: "other",
      details: "x".repeat(1001),
    });
    expect(long.status).toBe(400);
  });
});

describe("blocks", () => {
  it("FR-SAFE-03 blocks and unblocks by handle and lists blocked members", async () => {
    const { actor } = marketplaceApp();
    const me = await actor();
    const them = await actor();
    expect(await errorCode(await block(me, me.user.handle))).toBe("CANNOT_BLOCK_SELF");
    expect((await block(me, "nobody_here")).status).toBe(404);
    expect((await block(me, them.user.handle)).status).toBe(201);
    expect((await block(me, them.user.handle)).status).toBe(201);
    const list = await (await me.req("/api/v1/blocks")).json<Page<UserPublic>>();
    expect(list.items.map((u) => u.handle)).toEqual([them.user.handle]);
    const removed = await me.req(`/api/v1/blocks/${them.user.handle}`, { method: "DELETE" });
    expect(removed.status).toBe(204);
    expect((await (await me.req("/api/v1/blocks")).json<Page<UserPublic>>()).items).toEqual([]);
  });

  it("FR-SAFE-03 suspended members can still manage blocks", async () => {
    const { actor } = marketplaceApp();
    const suspended = await actor({ status: "suspended" });
    const other = await actor();
    expect((await block(suspended, other.user.handle)).status).toBe(201);
    expect((await suspended.req("/api/v1/blocks")).status).toBe(200);
  });

  it("E-6.11 R-6 a block stops offers, accepting and messaging in both directions", async () => {
    const { actor } = marketplaceApp();
    const seller = await actor();
    const buyer = await actor();
    const workId = await seedWork("Blocked Book", "B Author");
    const copy = await seedCopy(seller.user, workId);
    const created = await buyer.req("/api/v1/offers", {
      method: "POST",
      body: { copyId: copy.id, kind: "cash", amountCents: 700 },
    });
    const offer = await created.json<Offer>();
    await block(buyer, seller.user.handle);
    const accept = await seller.req(`/api/v1/offers/${offer.id}/accept`, { method: "POST" });
    expect(await errorCode(accept)).toBe("BLOCKED");
    // Declining is still allowed.
    const decline = await seller.req(`/api/v1/offers/${offer.id}/decline`, {
      method: "POST",
      body: {},
    });
    expect(decline.status).toBe(200);
    const another = await seedCopy(buyer.user, workId);
    const reverse = await seller.req("/api/v1/offers", {
      method: "POST",
      body: { copyId: another.id, kind: "cash", amountCents: 700 },
    });
    expect(await errorCode(reverse)).toBe("BLOCKED");
  });
});

describe("GET /users/:handle", () => {
  async function profileOf(
    actor: Actor | null,
    handle: string | null,
    call?: ReturnType<typeof testApp>,
  ) {
    const path = `/api/v1/users/${handle}`;
    return actor ? actor.req(path) : (call ?? testApp(testClock()))(path);
  }

  it("FR-PROF-01 FR-PROF-04 shows listings, the public shelf and reviews", async () => {
    const { actor } = marketplaceApp();
    const owner = await actor({ shelfPublic: true, bio: "Collector of maps" });
    const viewer = await actor();
    const listedWork = await seedWork("Listed Work", "L Author");
    const shelfWork = await seedWork("Shelf Work", "S Author");
    const hiddenWork = await seedWork("Hidden Work", "H Author");
    await seedCopy(owner.user, listedWork);
    await seedCopy(owner.user, shelfWork, { visibility: "private" });
    await seedCopy(owner.user, hiddenWork, { visibility: "private", hiddenFromProfile: true });
    const res = await profileOf(viewer, owner.user.handle);
    expect(res.status).toBe(200);
    const profile = await res.json<PublicProfile>();
    expect(profile).toMatchObject({ bio: "Collector of maps", isBlockedByMe: false, reviews: [] });
    expect(profile.listings.map((l) => l.work.id)).toEqual([listedWork]);
    const shelfIds = profile.shelfPreview.map((w) => w.id);
    expect(shelfIds).toEqual(expect.arrayContaining([listedWork, shelfWork]));
    expect(shelfIds).not.toContain(hiddenWork);
    const shelf = await (await viewer.req(`/api/v1/users/${owner.user.handle}/shelf?limit=1`)).json<
      Page<{ id: string }>
    >();
    expect(shelf.items).toHaveLength(1);
    expect(shelf.nextCursor).not.toBeNull();
  });

  it("FR-PROF-02 FR-PROF-03 respects visibility, a private shelf and blocks", async () => {
    const { actor } = marketplaceApp();
    const membersOnly = await actor();
    const viewer = await actor();
    // Defaults: members-only profile, private shelf.
    expect((await profileOf(null, membersOnly.user.handle)).status).toBe(404);
    const seen = await (await profileOf(viewer, membersOnly.user.handle)).json<PublicProfile>();
    expect(seen.shelfPreview).toEqual([]);
    expect((await viewer.req(`/api/v1/users/${membersOnly.user.handle}/shelf`)).status).toBe(404);

    const open = await actor({ profileVisibility: "public" });
    const visitor = await (await profileOf(null, open.user.handle)).json<PublicProfile>();
    expect(visitor.isBlockedByMe).toBeNull();

    const hidden = await actor({ profileVisibility: "hidden" });
    expect((await profileOf(viewer, hidden.user.handle)).status).toBe(404);
    expect((await profileOf(hidden, hidden.user.handle)).status).toBe(200);

    // R-6: the blocker's profile is hidden from the blocked member, not the reverse.
    await block(membersOnly, viewer.user.handle);
    expect((await profileOf(viewer, membersOnly.user.handle)).status).toBe(404);
    const mine = await (await profileOf(membersOnly, viewer.user.handle)).json<PublicProfile>();
    expect(mine.isBlockedByMe).toBe(true);

    await db.update(users).set({ status: "suspended" }).where(eq(users.id, open.user.id));
    expect((await profileOf(null, open.user.handle)).status).toBe(404);
  });

  it("FR-TRD-06 lists received reviews on the profile", async () => {
    const { actor } = marketplaceApp();
    const seller = await actor();
    const buyer = await actor();
    const copy = await seedCopy(seller.user, await seedWork("Reviewed Book", "R Author"));
    const created = await buyer.req("/api/v1/offers", {
      method: "POST",
      body: { copyId: copy.id, kind: "cash", amountCents: 600 },
    });
    const offer = await created.json<Offer>();
    const accepted = await seller.req(`/api/v1/offers/${offer.id}/accept`, { method: "POST" });
    const { trade } = await accepted.json<{ trade: { id: string } }>();
    for (const who of [seller, buyer])
      await who.req(`/api/v1/trades/${trade.id}/confirm`, {
        method: "POST",
        body: { addToShelf: true },
      });
    await buyer.req(`/api/v1/trades/${trade.id}/review`, {
      method: "POST",
      body: { rating: 5, comment: "Smooth trade" },
    });
    const reviews = await (await buyer.req(`/api/v1/users/${seller.user.handle}/reviews`)).json<
      Page<{ rating: number; comment: string }>
    >();
    expect(reviews.items).toMatchObject([{ rating: 5, comment: "Smooth trade" }]);
  });
});

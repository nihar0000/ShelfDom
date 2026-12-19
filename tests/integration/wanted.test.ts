/**
 * Wanted list and matching (SPEC.md §4.7.9, FR-WANT, §4.8 `wanted.match`;
 * M4 acceptance criterion 3).
 */
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import type { BookDetail } from "../../src/shared/schemas/library.ts";
import type { Listing } from "../../src/shared/schemas/listings.ts";
import type { WantedItem } from "../../src/shared/schemas/wanted.ts";
import { notifications, wantedItems, wantedNotifications } from "../../src/worker/db/schema.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import { runWantedMatch } from "../../src/worker/services/marketplace/wanted-matcher.ts";
import {
  type CatalogFakes,
  capturingQueue,
  catalogFakes,
  drainJobs,
  seedWork,
} from "./catalog-fakes.ts";
import { db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";
import { errorCode, seedBlock, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

async function setup() {
  const clock = testClock();
  const { sent, queue } = capturingQueue();
  const call = testApp(clock, { JOBS: queue });
  const buyer = await seedUser("member", { fsa: "M5V" });
  const cookie = await sessionFor(buyer);
  const want = (body: Record<string, unknown>) =>
    call("/api/v1/wanted", { method: "POST", cookie, body });
  return { clock, call, sent, queue, buyer, cookie, want };
}

async function matchNotifications(userId: string) {
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.type, "wanted_match")));
}

describe("POST /wanted", () => {
  it("FR-WANT-01 FR-WANT-02 creates with defaults and refuses a second active entry", async () => {
    const { want } = await setup();
    const workId = await seedWork("Wanted One", "A Author");
    const res = await want({ workId, maxPriceCents: 1500, note: " For my sister " });
    expect(res.status).toBe(201);
    const item = await res.json<WantedItem>();
    expect(item).toMatchObject({
      radiusKm: 25,
      alertMode: "instant",
      status: "active",
      maxPriceCents: 1500,
      note: "For my sister",
      matchCount: 0,
    });
    const again = await want({ workId });
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe("WANTED_DUPLICATE");
  });

  it("FR-WANT-03 refuses a 51st active entry", async () => {
    const { want, buyer } = await setup();
    const workIds = [];
    for (let i = 0; i < 51; i++) workIds.push(await seedWork(`Limit ${i}`, "A"));
    const rows = workIds.slice(0, 50).map((workId) => ({
      id: newId("wnt", T0),
      userId: buyer.id,
      workId,
      radiusKm: 25,
      createdAt: T0,
      updatedAt: T0,
    }));
    // D1 allows 100 bound parameters per statement.
    for (let i = 0; i < rows.length; i += 10)
      await db.insert(wantedItems).values(rows.slice(i, i + 10));
    const res = await want({ workId: workIds[50] });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("WANTED_LIMIT");
  });

  it("FR-WANT-05 returns current matches and records them as seen without notifying", async () => {
    const { want, buyer, queue } = await setup();
    const workId = await seedWork("Already Listed", "A");
    const seller = await seedUser("member", { fsa: "M5J" });
    const copy = await seedCopy(seller, workId);
    const item = await (await want({ workId })).json<WantedItem>();
    expect(item.matchCount).toBe(1);
    const recorded = await db
      .select()
      .from(wantedNotifications)
      .where(eq(wantedNotifications.wantedId, item.id));
    expect(recorded).toEqual([expect.objectContaining({ copyId: copy.id, notified: false })]);
    // A later match run for the same copy doesn't notify the pair.
    await runWantedMatch(db, queue, copy.id, T0);
    expect(await matchNotifications(buyer.id)).toHaveLength(0);
  });
});

describe("wanted.match", () => {
  it("FR-WANT-04 FR-WANT-05 notifies once per (entry, copy), respecting radius, price and blocks", async () => {
    const { call, sent, queue, clock } = await setup();
    const workId = await seedWork("Match Me", "A");
    const seller = await seedUser("member", { fsa: "M5V" });
    const sellerCookie = await sessionFor(seller);
    const entry = async (fsa: string, values: Partial<typeof wantedItems.$inferInsert> = {}) => {
      const user = await seedUser("member", { fsa });
      await db.insert(wantedItems).values({
        id: newId("wnt", T0),
        userId: user.id,
        workId,
        radiusKm: 25,
        createdAt: T0,
        updatedAt: T0,
        ...values,
      });
      return user;
    };
    const near = await entry("M5J");
    const inApp = await entry("M6G", { alertMode: "in_app" });
    const tooFar = await entry("M1B"); // 25.2 km
    const tooCheap = await entry("M5J", { maxPriceCents: 500 });
    const blocked = await entry("M5J");
    await seedBlock(blocked.id, seller.id);

    const copy = await seedCopy(seller, workId, { visibility: "private" });
    const listed = await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie: sellerCookie,
      body: { visibility: "for_sale", condition: "good", askingPriceCents: 1000 },
    });
    expect(listed.status).toBe(200);
    expect(sent).toEqual([{ type: "wanted.match", v: 1, copyId: copy.id }]);

    const result = await runWantedMatch(db, queue, copy.id, clock.now);
    sent.splice(0, 1);
    expect(result.notified).toBe(2);
    expect(await matchNotifications(near.id)).toHaveLength(1);
    expect(await matchNotifications(inApp.id)).toHaveLength(1);
    for (const user of [tooFar, tooCheap, blocked])
      expect(await matchNotifications(user.id)).toHaveLength(0);
    // Push only for `instant` entries.
    const pushes = sent.filter((job) => job.type === "push.send");
    expect(pushes.map((job) => job.type === "push.send" && job.userId)).toEqual([near.id]);
    sent.length = 0;

    // A price drop below the cheap entry's maximum notifies it, and only it.
    await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie: sellerCookie,
      body: { askingPriceCents: 400 },
    });
    expect(sent).toEqual([{ type: "wanted.match", v: 1, copyId: copy.id }]);
    await drainJobs(sent, queue, () => clock.now);
    expect(await matchNotifications(tooCheap.id)).toHaveLength(1);
    expect(await matchNotifications(near.id)).toHaveLength(1);

    // The notification renders title, price and distance (§13.5).
    const nearCookie = await sessionFor(near);
    const list = await (await call("/api/v1/notifications", { cookie: nearCookie })).json<
      Page<{ title: string; body: string; href: string }>
    >();
    expect(list.items[0]).toMatchObject({
      title: "Match Me is available nearby",
      body: "$10.00 · ~2 km away",
      href: `/l/${copy.id}`,
    });
  });

  it("FR-WANT-05 a price rise or a private copy queues no match job", async () => {
    const { call, sent } = await setup();
    const seller = await seedUser("member", { fsa: "M5V" });
    const cookie = await sessionFor(seller);
    const copy = await seedCopy(seller, await seedWork("No Rematch", "A"));
    await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie,
      body: { askingPriceCents: 2000 },
    });
    await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie,
      body: { sellerNotes: "x" },
    });
    expect(sent).toEqual([]);
  });
});

describe("wanted entries", () => {
  it("FR-WANT-06 lists matches nearest first; PATCH widening records new matches as seen", async () => {
    const { call, cookie, want } = await setup();
    const workId = await seedWork("Widen", "A");
    const near = await seedCopy(await seedUser("member", { fsa: "M5J" }), workId);
    const mid = await seedCopy(await seedUser("member", { fsa: "L5B" }), workId); // ~20 km
    const item = await (await want({ workId, radiusKm: 10 })).json<WantedItem>();
    expect(item.matchCount).toBe(1);

    const patched = await call(`/api/v1/wanted/${item.id}`, {
      method: "PATCH",
      cookie,
      body: { radiusKm: 25 },
    });
    expect((await patched.json<WantedItem>()).matchCount).toBe(2);
    const seen = await db
      .select()
      .from(wantedNotifications)
      .where(eq(wantedNotifications.wantedId, item.id));
    expect(seen.map((row) => row.copyId).sort()).toEqual([near.id, mid.id].sort());

    const matches = await (await call(`/api/v1/wanted/${item.id}/matches`, { cookie })).json<
      Page<Listing>
    >();
    expect(matches.items.map((listing) => listing.copyId)).toEqual([near.id, mid.id]);
  });

  it("§4.7.9 lists active entries, removes one, and shows myWanted on the book page", async () => {
    const { call, cookie, want } = await setup();
    const workId = await seedWork("Book Page Want", "A");
    const item = await (await want({ workId })).json<WantedItem>();
    const book = await (await call(`/api/v1/books/${workId}`, { cookie })).json<BookDetail>();
    expect(book.myWanted?.id).toBe(item.id);
    expect(book.wantedCount).toBe(1);

    const list = await (await call("/api/v1/wanted", { cookie })).json<Page<WantedItem>>();
    expect(list.items.map((entry) => entry.id)).toContain(item.id);
    expect((await call(`/api/v1/wanted/${item.id}`, { method: "DELETE", cookie })).status).toBe(
      204,
    );
    const after = await (await call("/api/v1/wanted", { cookie })).json<Page<WantedItem>>();
    expect(after.items.map((entry) => entry.id)).not.toContain(item.id);
    // Removing frees the slot for a new entry for the same work.
    expect((await want({ workId })).status).toBe(201);
  });

  it("§4.7.9 GET /wanted/:id returns the owner's entry, active or fulfilled, with its matches", async () => {
    const { call, cookie, want } = await setup();
    const workId = await seedWork("Single Entry", "A");
    await seedCopy(await seedUser("member", { fsa: "M5J" }), workId);
    const item = await (await want({ workId })).json<WantedItem>();
    const res = await call(`/api/v1/wanted/${item.id}`, { cookie });
    expect(res.status).toBe(200);
    expect(await res.json<WantedItem>()).toMatchObject({
      id: item.id,
      status: "active",
      matchCount: 1,
    });

    await db.update(wantedItems).set({ status: "fulfilled" }).where(eq(wantedItems.id, item.id));
    const fulfilled = await call(`/api/v1/wanted/${item.id}`, { cookie });
    expect(fulfilled.status).toBe(200);
    expect(await fulfilled.json<WantedItem>()).toMatchObject({
      status: "fulfilled",
      matchCount: 0,
    });
  });

  it("§4.7.9 GET /wanted/:id is NOT_FOUND for removed entries and other members", async () => {
    const { call, cookie, want } = await setup();
    const item = await (
      await want({ workId: await seedWork("Gone Soon", "A") })
    ).json<WantedItem>();
    const other = await sessionFor(await seedUser("member"));
    const stranger = await call(`/api/v1/wanted/${item.id}`, { cookie: other });
    expect(stranger.status).toBe(404);
    expect(await errorCode(stranger)).toBe("NOT_FOUND");
    expect((await call(`/api/v1/wanted/${item.id}`, { method: "DELETE", cookie })).status).toBe(
      204,
    );
    expect((await call(`/api/v1/wanted/${item.id}`, { cookie })).status).toBe(404);
  });

  it("§4.6 other members' entries are NOT_FOUND", async () => {
    const { call, want } = await setup();
    const item = await (await want({ workId: await seedWork("Mine", "A") })).json<WantedItem>();
    const other = await sessionFor(await seedUser("member"));
    const res = await call(`/api/v1/wanted/${item.id}`, {
      method: "PATCH",
      cookie: other,
      body: { radiusKm: 5 },
    });
    expect(res.status).toBe(404);
  });
});

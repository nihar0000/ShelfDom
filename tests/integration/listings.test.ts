/**
 * Listings, saved listings and demand signals (SPEC.md §4.7.10, FR-LIST,
 * FR-DEM, §4.5 query plan for "listings near me").
 */
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/shared/dates.ts";
import { newId } from "../../src/shared/ids.ts";
import type { Copy } from "../../src/shared/schemas/library.ts";
import type {
  DemandSignals,
  Listing,
  ListingDetail,
  SavedListing,
  WantedFromShelf,
} from "../../src/shared/schemas/listings.ts";
import { copyViews, savedCopies, wantedItems } from "../../src/worker/db/schema.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import { searchListings } from "../../src/worker/services/marketplace/listings.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";
import { errorCode, seedBlock, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const config = { COVERS_BASE_URL: "https://covers.openlibrary.org" };

async function setup() {
  const clock = testClock();
  const call = testApp(clock);
  const viewer = await seedUser("member", { fsa: "M5V" });
  const cookie = await sessionFor(viewer);
  return { clock, call, viewer, cookie };
}

/** A unique search term so parallel test files never see each other's listings. */
function uniqueTitle(base: string) {
  return `${base} ${crypto.randomUUID().slice(0, 8)}`;
}

describe("GET /listings", () => {
  it("FR-LIST-01 returns listings within the radius, nearest first, never the viewer's own", async () => {
    const { call, viewer, cookie } = await setup();
    const title = uniqueTitle("Radius");
    const workId = await seedWork(title, "Ann Author");
    const near = await seedUser("member", { fsa: "M5J" }); // ~2 km
    const mid = await seedUser("member", { fsa: "M4C" }); // ~9 km
    const far = await seedUser("member", { fsa: "M1B" }); // ~25.2 km
    const nearCopy = await seedCopy(near, workId);
    const midCopy = await seedCopy(mid, workId, { listedAt: T0 + 1000 });
    await seedCopy(far, workId);
    await seedCopy(viewer, workId);

    const res = await call(`/api/v1/listings?q=${encodeURIComponent(title)}&radiusKm=25`, {
      cookie,
    });
    expect(res.status).toBe(200);
    const page = await res.json<Page<Listing>>();
    expect(page.items.map((item) => item.copyId)).toEqual([nearCopy.id, midCopy.id]);
    const first = page.items[0];
    expect(first?.distanceKm).toBeCloseTo(2, 0);
    expect(first?.areaLabel).toMatch(/ area$/);
    expect(first?.areaLabel).not.toMatch(/ area area$/);
    expect(first?.currency).toBe("CAD");
    expect(first?.seller.handle).toBe(near.handle);

    const newest = await (
      await call(`/api/v1/listings?q=${encodeURIComponent(title)}&radiusKm=25&sort=newest`, {
        cookie,
      })
    ).json<Page<Listing>>();
    expect(newest.items[0]?.copyId).toBe(midCopy.id);
  });

  it("FR-LIST-01 filters by type, minimum condition and maximum price", async () => {
    const { call, cookie } = await setup();
    const title = uniqueTitle("Filters");
    const workId = await seedWork(title, "Ann Author");
    const seller = await seedUser("member", { fsa: "M5J" });
    const cheap = await seedCopy(seller, workId, {
      askingPriceCents: 500,
      condition: "acceptable",
    });
    const pricey = await seedCopy(seller, workId, {
      askingPriceCents: 4000,
      condition: "like_new",
    });
    const free = await seedCopy(seller, workId, { askingPriceCents: 0 });
    const open = await seedCopy(seller, workId, { visibility: "open_to_offers", condition: "new" });
    const q = `q=${encodeURIComponent(title)}`;
    const ids = async (extra: string) =>
      (await (await call(`/api/v1/listings?${q}&${extra}`, { cookie })).json<Page<Listing>>()).items
        .map((item) => item.copyId)
        .sort();

    expect(await ids("type=free")).toEqual([free.id]);
    expect(await ids("type=open_to_offers")).toEqual([open.id]);
    expect(await ids("type=for_sale")).toEqual([cheap.id, pricey.id].sort());
    expect(await ids("minCondition=like_new")).toEqual([pricey.id, open.id].sort());
    expect(await ids("maxPriceCents=1000")).toEqual([cheap.id, free.id, open.id].sort());

    const byPrice = await (await call(`/api/v1/listings?${q}&sort=price`, { cookie })).json<
      Page<Listing>
    >();
    expect(byPrice.items.map((item) => item.copyId)).toEqual([
      free.id,
      cheap.id,
      pricey.id,
      open.id,
    ]);
  });

  it("FR-LIST-02 visitors must send an FSA; members use their own", async () => {
    const clock = testClock();
    const call = testApp(clock);
    const title = uniqueTitle("Visitor");
    const workId = await seedWork(title, "Ann Author");
    const seller = await seedUser("member", { fsa: "M5J" });
    const copy = await seedCopy(seller, workId);

    const missing = await call(`/api/v1/listings?q=${encodeURIComponent(title)}`);
    expect(missing.status).toBe(400);
    expect(await errorCode(missing)).toBe("LOCATION_REQUIRED");

    const res = await call(`/api/v1/listings?q=${encodeURIComponent(title)}&fsa=m5v`);
    const page = await res.json<Page<Listing>>();
    expect(page.items.map((item) => item.copyId)).toEqual([copy.id]);
    expect(page.items[0]?.savedByMe).toBe(false);
  });

  it("FR-LIST-06 E-6.11 hides suspended owners and members blocked in either direction", async () => {
    const { call, viewer, cookie } = await setup();
    const title = uniqueTitle("Hidden");
    const workId = await seedWork(title, "Ann Author");
    const visible = await seedUser("member", { fsa: "M5J" });
    const suspended = await seedUser("suspended", { fsa: "M5J" });
    const blockedByViewer = await seedUser("member", { fsa: "M5J" });
    const blockedViewer = await seedUser("member", { fsa: "M5J" });
    const keep = await seedCopy(visible, workId);
    await seedCopy(suspended, workId);
    await seedCopy(blockedByViewer, workId);
    await seedCopy(blockedViewer, workId);
    await seedBlock(viewer.id, blockedByViewer.id);
    await seedBlock(blockedViewer.id, viewer.id);

    const page = await (
      await call(`/api/v1/listings?q=${encodeURIComponent(title)}`, { cookie })
    ).json<Page<Listing>>();
    expect(page.items.map((item) => item.copyId)).toEqual([keep.id]);
  });

  it("§4.6 pages through results with an opaque cursor", async () => {
    const { call, cookie } = await setup();
    const title = uniqueTitle("Pages");
    const workId = await seedWork(title, "Ann Author");
    const seller = await seedUser("member", { fsa: "M5J" });
    for (let i = 0; i < 5; i++) await seedCopy(seller, workId, { listedAt: T0 + i });
    const q = `/api/v1/listings?q=${encodeURIComponent(title)}&sort=newest&limit=2`;
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const url: string = cursor ? `${q}&cursor=${cursor}` : q;
      const page: Page<Listing> = await (await call(url, { cookie })).json<Page<Listing>>();
      seen.push(...page.items.map((item) => item.copyId));
      cursor = page.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(5);
  });
});

describe("GET /listings/:copyId", () => {
  it("FR-LIST-04 FR-LIST-05 shows other listings and records one view per viewer per day", async () => {
    const { clock, call, viewer, cookie } = await setup();
    const seller = await seedUser("member", { fsa: "M5J" });
    const workId = await seedWork(uniqueTitle("Detail"), "Ann Author");
    const copy = await seedCopy(seller, workId, { sellerNotes: "Pencil notes on page 3." });
    const other = await seedCopy(seller, await seedWork(uniqueTitle("Other"), "B"));

    const res = await call(`/api/v1/listings/${copy.id}`, { cookie });
    expect(res.status).toBe(200);
    const detail = await res.json<ListingDetail>();
    expect(detail.sellerNotes).toBe("Pencil notes on page 3.");
    expect(detail.otherListings.map((item) => item.copyId)).toEqual([other.id]);
    await call(`/api/v1/listings/${copy.id}`, { cookie });
    clock.advance(DAY_MS);
    await call(`/api/v1/listings/${copy.id}`, { cookie });
    // The owner and visitors never count.
    await call(`/api/v1/listings/${copy.id}`, { cookie: await sessionFor(seller) });
    await call(`/api/v1/listings/${copy.id}?fsa=M5V`);
    const views = await db.select().from(copyViews).where(eq(copyViews.copyId, copy.id));
    expect(views).toHaveLength(2);
    expect(views.every((view) => view.viewerId === viewer.id)).toBe(true);
  });

  it("§4.7.10 a sold listing is LISTING_GONE; a private copy is LISTING_NOT_FOUND", async () => {
    const { call, cookie } = await setup();
    const seller = await seedUser("member", { fsa: "M5J" });
    const workId = await seedWork(uniqueTitle("Gone"), "Ann Author");
    const sold = await seedCopy(seller, workId, { availability: "sold" });
    const hidden = await seedCopy(seller, workId, { visibility: "private" });
    const gone = await call(`/api/v1/listings/${sold.id}`, { cookie });
    expect(gone.status).toBe(410);
    expect(await errorCode(gone)).toBe("LISTING_GONE");
    const missing = await call(`/api/v1/listings/${hidden.id}`, { cookie });
    expect(missing.status).toBe(404);
    expect(await errorCode(missing)).toBe("LISTING_NOT_FOUND");
  });

  it("E-6.11 a blocked member's listing is not found", async () => {
    const { call, viewer, cookie } = await setup();
    const seller = await seedUser("member", { fsa: "M5J" });
    const copy = await seedCopy(seller, await seedWork(uniqueTitle("Blocked"), "A"));
    await seedBlock(seller.id, viewer.id);
    expect((await call(`/api/v1/listings/${copy.id}`, { cookie })).status).toBe(404);
  });
});

describe("saved listings", () => {
  it("FR-LIST-08 saves, lists with stillAvailable, and unsaves", async () => {
    const { call, cookie } = await setup();
    const seller = await seedUser("member", { fsa: "M5J" });
    const copy = await seedCopy(seller, await seedWork(uniqueTitle("Save"), "Ann Author"));
    const put = await call(`/api/v1/listings/${copy.id}/save`, { method: "PUT", cookie });
    expect(put.status).toBe(204);
    // Saving twice is harmless.
    expect((await call(`/api/v1/listings/${copy.id}/save`, { method: "PUT", cookie })).status).toBe(
      204,
    );
    const saved = await (await call("/api/v1/saved", { cookie })).json<Page<SavedListing>>();
    expect(saved.items.map((item) => [item.copyId, item.stillAvailable, item.savedByMe])).toEqual([
      [copy.id, true, true],
    ]);
    const del = await call(`/api/v1/listings/${copy.id}/save`, { method: "DELETE", cookie });
    expect(del.status).toBe(204);
    expect(
      (await (await call("/api/v1/saved", { cookie })).json<Page<SavedListing>>()).items,
    ).toEqual([]);
  });

  it("FR-LIST-08 refuses a 201st save", async () => {
    const { call, viewer, cookie } = await setup();
    const seller = await seedUser("member", { fsa: "M5J" });
    const workId = await seedWork(uniqueTitle("Many"), "Ann Author");
    const rows = [];
    for (let i = 0; i < 200; i++) rows.push(await seedCopy(seller, workId));
    for (let i = 0; i < rows.length; i += 20)
      await db
        .insert(savedCopies)
        .values(
          rows
            .slice(i, i + 20)
            .map((row) => ({ userId: viewer.id, copyId: row.id, createdAt: T0 })),
        );
    const extra = await seedCopy(seller, workId);
    const res = await call(`/api/v1/listings/${extra.id}/save`, { method: "PUT", cookie });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("SAVED_LIMIT");
  }, 30_000);
});

describe("demand signals", () => {
  async function want(userId: string, workId: string, radiusKm = 25) {
    await db.insert(wantedItems).values({
      id: newId("wnt", T0),
      userId,
      workId,
      radiusKm,
      createdAt: T0,
      updatedAt: T0,
    });
  }

  it("FR-DEM-01 FR-DEM-04 counts nearby and Canada-wide wants, views, saves and offers", async () => {
    const { call, viewer, cookie } = await setup();
    const workId = await seedWork(uniqueTitle("Demand"), "Ann Author");
    const copy = await seedCopy(viewer, workId);
    const nearA = await seedUser("member", { fsa: "M5J" });
    const nearB = await seedUser("member", { fsa: "M6G" });
    const tooFar = await seedUser("member", { fsa: "M1B" }); // 25.2 km, radius 25
    const blocked = await seedUser("member", { fsa: "M5J" });
    await want(nearA.id, workId);
    await want(nearB.id, workId, 5);
    await want(tooFar.id, workId);
    await want(blocked.id, workId);
    await want(viewer.id, workId);
    await seedBlock(viewer.id, blocked.id);
    await db.insert(savedCopies).values({ userId: nearA.id, copyId: copy.id, createdAt: T0 });
    await db.insert(copyViews).values([
      { copyId: copy.id, viewerId: nearA.id, day: Math.floor(T0 / DAY_MS) },
      { copyId: copy.id, viewerId: nearB.id, day: Math.floor(T0 / DAY_MS) - 7 },
    ]);

    const res = await call(`/api/v1/library/${copy.id}/demand`, { cookie });
    expect(res.status).toBe(200);
    expect(await res.json<DemandSignals>()).toEqual({
      wantedNearby: 2,
      wantedCanada: 4,
      views7d: 1,
      saves: 1,
      offersOpen: 0,
      level: "in_demand",
    });
    // FR-DEM-05: the library card carries the level.
    const library = await (await call("/api/v1/library", { cookie })).json<Page<Copy>>();
    expect(library.items.find((item) => item.id === copy.id)?.demandLevel).toBe("in_demand");
  });

  it("FR-DEM-03 lists available copies wanted nearby, most wanted first, private ones included", async () => {
    const { call, viewer, cookie } = await setup();
    const one = await seedWork(uniqueTitle("One"), "A");
    const two = await seedWork(uniqueTitle("Two"), "B");
    const none = await seedWork(uniqueTitle("None"), "C");
    const a = await seedCopy(viewer, one, { visibility: "private" });
    const b = await seedCopy(viewer, two);
    await seedCopy(viewer, none);
    for (let i = 0; i < 2; i++) await want((await seedUser("member", { fsa: "M5J" })).id, two);
    await want((await seedUser("member", { fsa: "M5J" })).id, one);
    await want((await seedUser("member", { fsa: "V6B" })).id, none);

    const res = await (
      await call("/api/v1/library/wanted-from-shelf", { cookie })
    ).json<WantedFromShelf>();
    expect(res.items.map((item) => [item.copy.id, item.demand.wantedNearby])).toEqual([
      [b.id, 2],
      [a.id, 1],
    ]);
  });

  it("§4.7.7 demand for someone else's copy is NOT_FOUND", async () => {
    const { call, cookie } = await setup();
    const other = await seedUser("member");
    const copy = await seedCopy(other, await seedWork(uniqueTitle("Theirs"), "A"));
    expect((await call(`/api/v1/library/${copy.id}/demand`, { cookie })).status).toBe(404);
  });
});

describe("§4.5 query plan", () => {
  it("§4.5 FR-LIST-01 listings near me use idx_copies_listing_geo, never a full scan", async () => {
    const viewer = await seedUser("member", { fsa: "M5V" });
    const statements: { sql: string; params: unknown[] }[] = [];
    const original = env.DB.prepare.bind(env.DB);
    env.DB.prepare = ((query: string) => {
      const stmt = original(query);
      const bind = stmt.bind.bind(stmt);
      stmt.bind = (...params: unknown[]) => {
        statements.push({ sql: query, params });
        return bind(...params);
      };
      return stmt;
    }) as typeof env.DB.prepare;
    try {
      await searchListings(
        db,
        config,
        { id: viewer.id, fsa: "M5V" },
        {
          originFsa: "M5V",
          radiusKm: 25,
          sort: "nearest",
          limit: 20,
        },
      );
    } finally {
      env.DB.prepare = original;
    }
    const listing = statements.find((s) => /json_each/.test(s.sql));
    if (!listing) throw new Error("listing query not captured");
    const plan = (
      await original(`EXPLAIN QUERY PLAN ${listing.sql}`)
        .bind(...listing.params)
        .all<{ detail: string }>()
    ).results
      .map((row) => row.detail)
      .join(" | ");
    expect(plan).toContain("idx_copies_listing_geo");
    expect(plan).not.toMatch(/SCAN copies(?! USING)/);
  });
});

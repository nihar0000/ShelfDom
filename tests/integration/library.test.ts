/**
 * Library (SPEC.md §4.7.7, FR-LIB, FR-OWN).
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import type { Copy, CreateCopyResponse } from "../../src/shared/schemas/library.ts";
import { copies, editions, offers, users } from "../../src/worker/db/schema.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

async function setup() {
  const clock = testClock();
  const call = testApp(clock);
  const user = await seedUser("member");
  const cookie = await sessionFor(user);
  const add = (body: Record<string, unknown>) =>
    call("/api/v1/library", { method: "POST", cookie, body: { addedVia: "search", ...body } });
  return { clock, call, user, cookie, add };
}

describe("POST /library", () => {
  it("FR-LIB-08 adds a copy and reports an existing copy as duplicateOf", async () => {
    const { add, user } = await setup();
    const workId = await seedWork("Middlemarch", "George Eliot");
    const first = await add({ workId });
    expect(first.status).toBe(201);
    const created = await first.json<CreateCopyResponse>();
    expect(created.duplicateOf).toBeNull();
    expect(created.copy.visibility).toBe("private");
    expect(created.copy.work.title).toBe("Middlemarch");
    const second = await (await add({ workId })).json<CreateCopyResponse>();
    expect(second.duplicateOf).toBe(created.copy.id);
    // FR-CREST-07: library changes mark the Crest for recomputation.
    const row = await db.select().from(users).where(eq(users.id, user.id)).get();
    expect(row?.crestDirty).toBe(true);
  });

  it("§4.7.7 unknown works are WORK_NOT_FOUND", async () => {
    const { add } = await setup();
    const res = await add({ workId: newId("wrk", T0) });
    expect(res.status).toBe(404);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("WORK_NOT_FOUND");
  });

  it("FR-LIB-06 listings need a condition, and for-sale listings a price", async () => {
    const { add } = await setup();
    const workId = await seedWork("Persuasion", "Jane Austen");
    const noCondition = await add({ workId, visibility: "open_to_offers" });
    expect((await noCondition.json<{ error: { code: string } }>()).error.code).toBe(
      "CONDITION_REQUIRED",
    );
    const noPrice = await add({ workId, visibility: "for_sale", condition: "good" });
    expect((await noPrice.json<{ error: { code: string } }>()).error.code).toBe("PRICE_REQUIRED");
    const free = await add({
      workId,
      visibility: "for_sale",
      condition: "good",
      askingPriceCents: 0,
    });
    expect(free.status).toBe(201);
    const listed = (await free.json<CreateCopyResponse>()).copy;
    expect(listed.listedAt).not.toBeNull();
  });

  it("FR-LIB-05 refuses a 5,001st active copy", async () => {
    const { add, user } = await setup();
    const workId = await seedWork("Bulk", "Author Bulk");
    const rows = Array.from({ length: 5000 }, () => ({
      id: newId("cpy", T0),
      ownerId: user.id,
      workId,
      ownerFsa: "M5V",
      addedVia: "search" as const,
      createdAt: T0,
      updatedAt: T0,
    }));
    for (let i = 0; i < rows.length; i += 10) await db.insert(copies).values(rows.slice(i, i + 10));
    const res = await add({ workId });
    expect(res.status).toBe(409);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("LIBRARY_LIMIT");
  }, 30_000); // seeding 5,000 rows overruns 5 s when suites run in parallel

  it("§4.7.7 an edition must belong to the work", async () => {
    const { add } = await setup();
    const workId = await seedWork("Emma", "Jane Austen");
    const otherWork = await seedWork("Sense and Sensibility", "Jane Austen");
    const editionId = newId("edn", T0);
    await db.insert(editions).values({
      id: editionId,
      workId: otherWork,
      isbn13: "9780141439587",
      fetchedAt: T0,
      createdAt: T0,
    });
    const res = await add({ workId, editionId });
    expect(res.status).toBe(400);
  });
});

describe("GET /library", () => {
  it("FR-LIB-01 filters, searches, sorts and paginates 30 per page by default", async () => {
    const { add, call, cookie, clock } = await setup();
    const a = await seedWork("Anna Karenina", "Leo Tolstoy", { rarity: 0.1 });
    const b = await seedWork("Beloved", "Toni Morrison", { rarity: 0.5 });
    const c = await seedWork("Catch-22", "Joseph Heller");
    await add({ workId: a });
    clock.advance(1000);
    await add({ workId: b, visibility: "open_to_offers", condition: "good" });
    clock.advance(1000);
    await add({ workId: c });

    const titles = async (query: string) =>
      (
        await (await call(`/api/v1/library?${query}`, { cookie })).json<{ items: Copy[] }>()
      ).items.map((copy) => copy.work.title);
    expect(await titles("sort=title")).toEqual(["Anna Karenina", "Beloved", "Catch-22"]);
    expect(await titles("sort=recent")).toEqual(["Catch-22", "Beloved", "Anna Karenina"]);
    // Author A–Z: Joseph Heller, Leo Tolstoy, Toni Morrison.
    expect(await titles("sort=author")).toEqual(["Catch-22", "Anna Karenina", "Beloved"]);
    // Rarest first; unknown rarity last.
    expect(await titles("sort=rarity")).toEqual(["Beloved", "Anna Karenina", "Catch-22"]);
    expect(await titles("visibility=open_to_offers")).toEqual(["Beloved"]);
    expect(await titles("q=karen")).toEqual(["Anna Karenina"]);
    expect(await titles("q=morrison")).toEqual(["Beloved"]);

    const page1 = await (await call("/api/v1/library?sort=title&limit=2", { cookie })).json<{
      items: Copy[];
      nextCursor: string;
    }>();
    expect(page1.items).toHaveLength(2);
    const page2 = await (
      await call(`/api/v1/library?sort=title&limit=2&cursor=${page1.nextCursor}`, { cookie })
    ).json<{ items: Copy[]; nextCursor: string | null }>();
    expect(page2.items.map((copy) => copy.work.title)).toEqual(["Catch-22"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("§4.6 a member never sees another member's copies", async () => {
    const { add } = await setup();
    const workId = await seedWork("Private Book", "Some Author");
    const created = await (await add({ workId })).json<CreateCopyResponse>();
    const stranger = await seedUser("member");
    const call = testApp(testClock());
    const cookie = await sessionFor(stranger);
    const list = await (await call("/api/v1/library", { cookie })).json<{ items: Copy[] }>();
    expect(list.items).toHaveLength(0);
    expect((await call(`/api/v1/library/${created.copy.id}`, { cookie })).status).toBe(404);
    expect(
      (await call(`/api/v1/library/${created.copy.id}`, { method: "DELETE", cookie })).status,
    ).toBe(404);
  });
});

describe("PATCH and DELETE /library/:copyId", () => {
  it("FR-LIB-02 FR-LIB-07 edits fields and sets listed_at when a copy becomes a listing", async () => {
    const { add, call, cookie } = await setup();
    const workId = await seedWork("Ulysses", "James Joyce");
    const { copy } = await (await add({ workId })).json<CreateCopyResponse>();
    expect(copy.listedAt).toBeNull();
    const res = await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie,
      body: {
        visibility: "for_sale",
        condition: "very_good",
        askingPriceCents: 1500,
        sellerNotes: "Light wear.",
      },
    });
    expect(res.status).toBe(200);
    const updated = await res.json<Copy>();
    expect(updated.visibility).toBe("for_sale");
    expect(updated.askingPriceCents).toBe(1500);
    expect(updated.listedAt).not.toBeNull();
    // FR-LIB-06: going private keeps condition and price.
    const priv = await (
      await call(`/api/v1/library/${copy.id}`, {
        method: "PATCH",
        cookie,
        body: { visibility: "private", sellerNotes: "" },
      })
    ).json<Copy>();
    expect(priv.condition).toBe("very_good");
    expect(priv.askingPriceCents).toBe(1500);
    expect(priv.sellerNotes).toBeNull();
  });

  it("FR-LIB-06 refuses a for-sale edit that clears the price", async () => {
    const { add, call, cookie } = await setup();
    const workId = await seedWork("Hamlet", "William Shakespeare");
    const { copy } = await (
      await add({ workId, visibility: "for_sale", condition: "good", askingPriceCents: 500 })
    ).json<CreateCopyResponse>();
    const res = await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie,
      body: { askingPriceCents: null },
    });
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("PRICE_REQUIRED");
  });

  it("FR-LIB-09 FR-LIB-04 a reserved copy can't change visibility or be removed", async () => {
    const { add, call, cookie } = await setup();
    const workId = await seedWork("Reserved Book", "Res Author");
    const { copy } = await (await add({ workId })).json<CreateCopyResponse>();
    await db.update(copies).set({ availability: "reserved" }).where(eq(copies.id, copy.id));
    const patch = await call(`/api/v1/library/${copy.id}`, {
      method: "PATCH",
      cookie,
      body: { visibility: "open_to_offers", condition: "good" },
    });
    expect((await patch.json<{ error: { code: string } }>()).error.code).toBe("COPY_RESERVED");
    const del = await call(`/api/v1/library/${copy.id}`, { method: "DELETE", cookie });
    expect(del.status).toBe(409);
  });

  it("FR-LIB-04 removing sets availability removed and closes open offers", async () => {
    const { add, call, cookie, user } = await setup();
    const workId = await seedWork("Removable", "Rem Author");
    const { copy } = await (
      await add({ workId, visibility: "open_to_offers", condition: "good" })
    ).json<CreateCopyResponse>();
    const buyer = await seedUser("member");
    const offerId = newId("off", T0);
    await db.insert(offers).values({
      id: offerId,
      negotiationId: offerId,
      copyId: copy.id,
      buyerId: buyer.id,
      sellerId: user.id,
      proposerId: buyer.id,
      recipientId: user.id,
      round: 1,
      kind: "cash",
      amountCents: 500,
      expiresAt: T0 + 86_400_000,
      createdAt: T0,
      updatedAt: T0,
    });
    const del = await call(`/api/v1/library/${copy.id}`, { method: "DELETE", cookie });
    expect(del.status).toBe(204);
    const row = await db.select().from(copies).where(eq(copies.id, copy.id)).get();
    expect(row?.availability).toBe("removed");
    const offer = await db.select().from(offers).where(eq(offers.id, offerId)).get();
    expect(offer?.status).toBe("declined");
    expect(offer?.declineReason).toBe("unavailable");
    expect((await call(`/api/v1/library/${copy.id}`, { cookie })).status).toBe(404);
  });

  it("FR-LIB-03 copy detail includes offer and loan lists", async () => {
    const { add, call, cookie } = await setup();
    const workId = await seedWork("Detail Book", "Det Author");
    const { copy } = await (
      await add({ workId, locationHint: "Study, top shelf" })
    ).json<CreateCopyResponse>();
    const detail = await (await call(`/api/v1/library/${copy.id}`, { cookie })).json<
      Copy & { openOffers: unknown[]; loanHistory: unknown[] }
    >();
    expect(detail.locationHint).toBe("Study, top shelf");
    expect(detail.openOffers).toEqual([]);
    expect(detail.loanHistory).toEqual([]);
  });
});

describe("GET /library/check", () => {
  it("FR-OWN-01 answers by work ID and by cached ISBN (ISBN-10 accepted)", async () => {
    const { add, call, cookie } = await setup();
    const workId = await seedWork("The Hobbit", "J. R. R. Tolkien");
    await db.insert(editions).values({
      id: newId("edn", T0),
      workId,
      isbn13: "9780547928227",
      fetchedAt: T0,
      createdAt: T0,
    });
    const before = await (await call(`/api/v1/library/check?workId=${workId}`, { cookie })).json<{
      owned: boolean;
    }>();
    expect(before.owned).toBe(false);
    await add({ workId, locationHint: "Bedroom" });
    const byWork = await (await call(`/api/v1/library/check?workId=${workId}`, { cookie })).json<{
      owned: boolean;
      copies: Copy[];
    }>();
    expect(byWork.owned).toBe(true);
    expect(byWork.copies[0]?.locationHint).toBe("Bedroom");
    const byIsbn = await (await call("/api/v1/library/check?isbn=054792822X", { cookie })).json<{
      owned: boolean;
    }>();
    expect(byIsbn.owned).toBe(true);
  });

  it("FR-OWN-01 needs exactly one of workId or isbn", async () => {
    const { call, cookie } = await setup();
    expect((await call("/api/v1/library/check", { cookie })).status).toBe(400);
    expect((await call("/api/v1/library/check?isbn=123", { cookie })).status).toBe(400);
  });

  it("FR-OWN-03 the ownership check stays under 500 ms at p95 locally", async () => {
    const { call, cookie, user } = await setup();
    const workId = await seedWork("Benchmark Book", "Bench Author");
    const rows = Array.from({ length: 300 }, (_, i) => ({
      id: newId("cpy", T0 + i),
      ownerId: user.id,
      workId,
      ownerFsa: "M5V",
      addedVia: "search" as const,
      createdAt: T0 + i,
      updatedAt: T0 + i,
    }));
    for (let i = 0; i < rows.length; i += 10) await db.insert(copies).values(rows.slice(i, i + 10));
    const durations: number[] = [];
    for (let i = 0; i < 40; i++) {
      const started = performance.now();
      const res = await call(`/api/v1/library/check?workId=${workId}`, { cookie });
      await res.arrayBuffer();
      durations.push(performance.now() - started);
    }
    durations.sort((x, y) => x - y);
    const p95 = durations[Math.floor(durations.length * 0.95) - 1] ?? Infinity;
    expect(p95).toBeLessThan(500);
  });
});

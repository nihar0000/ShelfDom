/**
 * Catalogue routes (SPEC.md §4.7.6, FR-CAT, FR-OWN-02). Each test uses its own
 * query strings because upstream responses are edge-cached for 24 h (FR-CAT-06).
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/shared/dates.ts";
import { newId } from "../../src/shared/ids.ts";
import type { BookSearchResponse, IsbnLookupResponse } from "../../src/shared/schemas/books.ts";
import type { BookDetail } from "../../src/shared/schemas/library.ts";
import { copies, editions, works } from "../../src/worker/db/schema.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code;

describe("GET /books/search", () => {
  it("§4.7.6 a one-character query is QUERY_TOO_SHORT", async () => {
    const call = testApp(testClock());
    const res = await call("/api/v1/books/search?q=a");
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("QUERY_TOO_SHORT");
  });

  it("FR-CAT-06 five local results skip Open Library", async () => {
    const call = testApp(testClock());
    for (let i = 0; i < 5; i++) await seedWork(`Zephyrine Chronicle ${i}`, "Ada Quill");
    const res = await call("/api/v1/books/search?q=zephyrine");
    const body = await res.json<BookSearchResponse>();
    expect(body.items).toHaveLength(5);
    expect(fakes.olSearchCalls).toHaveLength(0);
    // Visitors get public, cacheable results without ownership.
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(body.items.every((item) => item.ownedByMe === null)).toBe(true);
  });

  it("FR-CAT-06 FR-CAT-09 merges Open Library results without duplicates", async () => {
    const call = testApp(testClock());
    await seedWork("Quixotic Lanterns", "Bea Lumen", { olWorkKey: "/works/OL880001W" });
    fakes.olSearch = () => [
      { key: "/works/OL880001W", title: "Quixotic Lanterns", author_name: ["Bea Lumen"] },
      {
        key: "/works/OL880002W",
        title: "Quixotic Lanterns II",
        author_name: ["Bea Lumen"],
        cover_i: 42,
        readinglog_count: 3,
      },
    ];
    const body = await (
      await call("/api/v1/books/search?q=quixotic%20lanterns")
    ).json<BookSearchResponse>();
    expect(body.items.map((item) => item.title)).toEqual([
      "Quixotic Lanterns",
      "Quixotic Lanterns II",
    ]);
    expect(body.items[1]?.cover?.medium).toBe("https://covers.openlibrary.org/b/id/42-M.jpg");
    expect(fakes.olUserAgents[0]).toMatch(/^Shelfdom\/1\.0 \(\+https:\/\/localhost:5173; .+\)$/);
    // FR-CAT-02 FR-CAT-10: the new work is cached in D1 with popularity and rarity.
    const cached = await db
      .select()
      .from(works)
      .where(eq(works.olWorkKey, "/works/OL880002W"))
      .get();
    expect(cached?.readinglogCount).toBe(3);
    expect(cached?.rarity).toBeCloseTo(Math.log(2) / Math.log(5), 6);
  });

  it("FR-OWN-02 marks results the member owns", async () => {
    const call = testApp(testClock());
    const member = await seedUser("member");
    const owned = await seedWork("Velvet Orchard", "Cy Mott");
    await seedWork("Velvet Orchard Returns", "Cy Mott");
    await db.insert(copies).values({
      id: newId("cpy", T0),
      ownerId: member.id,
      workId: owned,
      ownerFsa: "M5V",
      addedVia: "search",
      createdAt: T0,
      updatedAt: T0,
    });
    const res = await call("/api/v1/books/search?q=velvet%20orchard", {
      cookie: await sessionFor(member),
    });
    const body = await res.json<BookSearchResponse>();
    expect(Object.fromEntries(body.items.map((item) => [item.title, item.ownedByMe]))).toEqual({
      "Velvet Orchard": true,
      "Velvet Orchard Returns": false,
    });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("§4.7.6 an Open Library outage with no local results is UPSTREAM_FAILED", async () => {
    const call = testApp(testClock());
    fakes.olStatus = 503;
    const res = await call("/api/v1/books/search?q=nonexistentwordzz");
    expect(res.status).toBe(502);
    expect(await errorCode(res)).toBe("UPSTREAM_FAILED");
  });
});

describe("GET /books/isbn/:isbn", () => {
  it("FR-CAT-07 rejects a bad checksum", async () => {
    const res = await testApp(testClock())("/api/v1/books/isbn/9780547928228");
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("ISBN_INVALID");
  });

  it("FR-CAT-07 looks up Open Library, then serves the cached edition from D1", async () => {
    const call = testApp(testClock());
    fakes.olIsbn["9780141439518"] = {
      edition: {
        key: "/books/OL55M",
        title: "Pride and Prejudice",
        publishers: ["Penguin Classics"],
        publish_date: "2003",
        number_of_pages: 480,
        physical_format: "Paperback",
        works: [{ key: "/works/OL66W" }],
      },
    };
    fakes.olWorks["/works/OL66W"] = {
      key: "/works/OL66W",
      title: "Pride and Prejudice",
      description: { value: "A novel of manners." },
      covers: [9],
    };
    fakes.olSearch = (params) =>
      params.get("q") === "isbn:9780141439518"
        ? [
            {
              key: "/works/OL66W",
              title: "Pride and Prejudice",
              author_name: ["Jane Austen"],
              cover_i: 9,
            },
          ]
        : [];
    const res = await call("/api/v1/books/isbn/0141439513");
    expect(res.status).toBe(200);
    const body = await res.json<IsbnLookupResponse>();
    expect(body.work.authors).toEqual(["Jane Austen"]);
    expect(body.work.description).toBe("A novel of manners.");
    expect(body.edition).toMatchObject({
      isbn13: "9780141439518",
      publisher: "Penguin Classics",
      format: "paperback",
      pageCount: 480,
    });
    const stored = await db
      .select()
      .from(editions)
      .where(eq(editions.isbn13, "9780141439518"))
      .get();
    expect(stored?.isbn10).toBe("0141439513");

    fakes.olStatus = 500;
    const again = await call("/api/v1/books/isbn/9780141439518");
    expect(again.status).toBe(200);
  });

  it("FR-CAT-07 an unknown ISBN is BOOK_NOT_FOUND", async () => {
    const res = await testApp(testClock())("/api/v1/books/isbn/9781234567897");
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("BOOK_NOT_FOUND");
  });

  it("FR-CAT-07 an Open Library outage is UPSTREAM_FAILED", async () => {
    fakes.olStatus = 500;
    const res = await testApp(testClock())("/api/v1/books/isbn/9780306406157");
    expect(res.status).toBe(502);
  });
});

describe("GET /books/:workId", () => {
  it("§4.7.6 an unknown work is WORK_NOT_FOUND", async () => {
    const res = await testApp(testClock())(`/api/v1/books/${newId("wrk", T0)}`);
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("WORK_NOT_FOUND");
  });

  it("§4.7.6 shows editions, nearby listings and the member's copies", async () => {
    const call = testApp(testClock());
    const workId = await seedWork("Gilead", "Marilynne Robinson");
    await db.insert(editions).values({
      id: newId("edn", T0),
      workId,
      isbn13: "9780312424404",
      fetchedAt: T0,
      createdAt: T0,
    });
    const member = await seedUser("member");
    const seller = await seedUser("member", { fsa: "M5J" });
    await db.insert(copies).values([
      {
        id: newId("cpy", T0),
        ownerId: member.id,
        workId,
        ownerFsa: "M5V",
        addedVia: "search",
        createdAt: T0,
        updatedAt: T0,
      },
      {
        id: newId("cpy", T0),
        ownerId: seller.id,
        workId,
        ownerFsa: "M5J",
        visibility: "for_sale",
        condition: "good",
        askingPriceCents: 900,
        listedAt: T0,
        addedVia: "search",
        createdAt: T0,
        updatedAt: T0,
      },
      {
        id: newId("cpy", T0),
        ownerId: seller.id,
        workId,
        ownerFsa: "M5J",
        visibility: "open_to_offers",
        condition: "good",
        listedAt: T0,
        addedVia: "search",
        createdAt: T0,
        updatedAt: T0,
      },
    ]);
    const detail = await (
      await call(`/api/v1/books/${workId}`, { cookie: await sessionFor(member) })
    ).json<BookDetail>();
    expect(detail.editions).toHaveLength(1);
    expect(detail.myCopies).toHaveLength(1);
    expect(detail.nearby).toEqual({ listingCount: 2, radiusKm: 25, fromPriceCents: 900 });
    expect(detail.wantedCount).toBe(0);
    expect(detail.taleStatus).toBeNull();

    const visitor = await (await call(`/api/v1/books/${workId}`)).json<BookDetail>();
    expect(visitor.myCopies).toBeNull();
    expect(visitor.nearby).toBeNull();
    const withFsa = await (await call(`/api/v1/books/${workId}?fsa=m5v`)).json<BookDetail>();
    expect(withFsa.nearby?.listingCount).toBe(2);
  });

  it("FR-CAT-02 refreshes a work cached more than 30 days ago", async () => {
    const clock = testClock();
    const call = testApp(clock);
    const workId = await seedWork("Stale Tome", "Old Author", {
      olWorkKey: "/works/OL881W",
      fetchedAt: T0 - 31 * DAY_MS,
    });
    fakes.olWorks["/works/OL881W"] = {
      key: "/works/OL881W",
      title: "Stale Tome",
      description: "Fresh description.",
    };
    const detail = await (await call(`/api/v1/books/${workId}`)).json<BookDetail>();
    expect(detail.work.description).toBe("Fresh description.");
    const row = await db.select().from(works).where(eq(works.id, workId)).get();
    expect(row?.fetchedAt).toBe(clock.now);
  });
});

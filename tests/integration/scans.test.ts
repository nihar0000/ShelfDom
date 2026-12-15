/**
 * Shelf scans (SPEC.md §4.7.8, FR-SCAN, E-2.x, §4.8 `scan.resolve`, §6.11.8).
 */
import { env } from "cloudflare:workers";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, dayBucket, MINUTE_MS } from "../../src/shared/dates.ts";
import { newId } from "../../src/shared/ids.ts";
import type { Scan } from "../../src/shared/schemas/scans.ts";
import { handleScheduled } from "../../src/worker/cron/index.ts";
import {
  copies,
  dailyCounters,
  scanItems,
  scans,
  type UserRow,
  works,
} from "../../src/worker/db/schema.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import {
  type CatalogFakes,
  capturingQueue,
  catalogFakes,
  drainJobs,
  type FakeBook,
  jpegBytes,
} from "./catalog-fakes.ts";
import { db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

async function setup(overrides: Partial<UserRow> = {}) {
  const clock = testClock();
  const { sent, queue } = capturingQueue();
  const logs: string[] = [];
  const logger = createLogger({}, { sink: (_level, line) => logs.push(line) });
  const call = testApp(clock, { JOBS: queue }, logger);
  const user = await seedUser("member", { scanNoticeAckAt: T0, ...overrides });
  const cookie = await sessionFor(user);
  const upload = (bytes = jpegBytes(), contentType = "image/jpeg", label = "Hall shelf") =>
    call(`/api/v1/scans?shelfLabel=${encodeURIComponent(label)}`, {
      method: "POST",
      cookie,
      rawBody: bytes,
      headers: { "Content-Type": contentType },
    });
  return { clock, sent, queue, logs, call, user, cookie, upload };
}

const book = (
  title: string,
  author: string | null,
  row: number,
  order: number,
  confidence = 0.95,
): FakeBook => ({
  title,
  author,
  row,
  order,
  confidence,
});

describe("POST /scans upload checks", () => {
  it("FR-SCAN-13 refuses a scan before the photo notice is acknowledged", async () => {
    const { upload } = await setup({ scanNoticeAckAt: null });
    const res = await upload();
    expect(res.status).toBe(409);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("SCAN_NOTICE_REQUIRED");
  });

  it("FR-SCAN-03 rejects other content types with 415", async () => {
    const { upload } = await setup();
    expect((await upload(jpegBytes(), "image/png")).status).toBe(415);
  });

  it("FR-SCAN-03 rejects bytes that aren't a JPEG or WebP with IMAGE_INVALID", async () => {
    const { upload } = await setup();
    const res = await upload(new TextEncoder().encode("GIF89a not a jpeg"));
    expect(res.status).toBe(400);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("IMAGE_INVALID");
  });

  it("FR-SCAN-03 rejects photos over 1,572,864 bytes with 413", async () => {
    const { upload } = await setup();
    expect((await upload(jpegBytes(1_572_865))).status).toBe(413);
  });

  it("FR-SCAN-03 accepts WebP magic bytes", async () => {
    const { upload } = await setup();
    const webp = new Uint8Array(64);
    webp.set(new TextEncoder().encode("RIFF"), 0);
    webp.set(new TextEncoder().encode("WEBP"), 8);
    expect((await upload(webp, "image/webp")).status).toBe(202);
  });
});

describe("J2 shelf scan, matching and confirmation", () => {
  it("FR-SCAN-08 FR-SCAN-10 FR-SCAN-11 FR-SCAN-12 extracts, matches in jobs and confirms", async () => {
    const { upload, sent, queue, clock, call, cookie, user } = await setup();
    fakes.gemini.push({
      kind: "books",
      books: [
        book("The Name of the Wind", "Patrick Rothfuss", 1, 1),
        book("Dune", "Frank Herbert", 1, 2, 0.6),
        book("Xqzv Blorp Gnarf", null, 2, 1),
      ],
    });
    fakes.olSearch = (params) => {
      const title = params.get("title");
      if (title === "The Name of the Wind")
        return [
          {
            key: "/works/OL9001W",
            title: "The Name of the Wind",
            author_name: ["Patrick Rothfuss"],
            cover_i: 1,
            readinglog_count: 5000,
          },
        ];
      if (title === "Dune")
        return [
          { key: "/works/OL9002W", title: "Dune", author_name: ["Frank Herbert"], cover_i: 2 },
        ];
      return [];
    };

    const res = await upload();
    expect(res.status).toBe(202);
    const scan = await res.json<Scan>();
    expect(scan.status).toBe("resolving");
    expect(scan.detectedCount).toBe(3);
    expect(scan.items.every((item) => item.status === "pending")).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: "scan.resolve", v: 1, scanId: scan.id });

    // FR-SCAN-08: the confirm endpoint refuses while items are still resolving.
    const early = await call(`/api/v1/scans/${scan.id}/confirm`, {
      method: "POST",
      cookie,
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: { items: [{ itemId: scan.items[0]?.id, action: "add" }] },
    });
    expect(early.status).toBe(409);

    await drainJobs(sent, queue, () => clock.now);
    const ready = await (await call(`/api/v1/scans/${scan.id}`, { cookie })).json<Scan>();
    expect(ready.status).toBe("ready");
    expect(ready.resolvedCount).toBe(3);
    const [wind, dune, blorp] = ready.items;
    expect(wind?.status).toBe("matched");
    expect(wind?.match?.work.title).toBe("The Name of the Wind");
    expect(dune?.status).toBe("needs_review"); // E-2.3: confidence 0.6 < 0.75
    expect(blorp?.status).toBe("unmatched"); // E-2.4
    expect(blorp?.match).toBeNull();
    expect(wind?.locationHint).toBe("Hall shelf · top row, 1st from left");
    expect(blorp?.locationHint).toBe("Hall shelf · bottom row, 1st from left");

    const confirm = await call(`/api/v1/scans/${scan.id}/confirm`, {
      method: "POST",
      cookie,
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: {
        items: [
          { itemId: wind?.id, action: "add" },
          { itemId: dune?.id, action: "add" },
          { itemId: blorp?.id, action: "skip" },
        ],
      },
    });
    expect(confirm.status).toBe(201);
    const confirmed = await confirm.json<{
      created: number;
      copies: { visibility: string; addedVia: string; locationHint: string }[];
    }>();
    expect(confirmed.created).toBe(2);
    expect(confirmed.copies.map((copy) => copy.visibility)).toEqual(["private", "private"]);
    expect(confirmed.copies.every((copy) => copy.addedVia === "shelf_scan")).toBe(true);
    expect(confirmed.copies.map((copy) => copy.locationHint).sort()).toEqual([
      "Hall shelf · top row, 1st from left",
      "Hall shelf · top row, 2nd from left",
    ]);

    const after = await db.select().from(scans).where(eq(scans.id, scan.id)).get();
    expect(after?.status).toBe("confirmed");
    const items = await db.select().from(scanItems).where(eq(scanItems.scanId, scan.id));
    expect(items.map((item) => item.status).sort()).toEqual(["added", "added", "skipped"]);
    const owned = await db.select().from(copies).where(eq(copies.ownerId, user.id));
    expect(owned).toHaveLength(2);

    // FR-SCAN-04: a successful scan counts toward today's quota.
    const quota = await (await call("/api/v1/scans/quota", { cookie })).json<{
      usedToday: number;
      limit: number;
      resetsAt: string;
    }>();
    expect(quota.usedToday).toBe(1);
    expect(quota.limit).toBe(5);
    expect(quota.resetsAt).toBe(new Date((dayBucket(T0) + 1) * DAY_MS).toISOString());
  });

  it("FR-CAT-11 retries Open Library by title alone when title + author finds nothing", async () => {
    const { upload, sent, queue, clock, call, cookie } = await setup();
    fakes.gemini.push({
      kind: "books",
      books: [book("THE COURAGE TO BE DISLIKED", "ICHIRO KISHIMI AND FUMITAKE KOGA", 1, 1)],
    });
    // Open Library's record spells the authors differently, so the author filter finds nothing.
    fakes.olSearch = (params) =>
      params.has("author")
        ? []
        : [
            {
              key: "/works/OL9200W",
              title: "The Courage to Be Disliked",
              author_name: ["Kishimi Ichirō", "Koga Fumitake"],
              cover_i: 9,
            },
          ];

    const scan = await (await upload()).json<Scan>();
    await drainJobs(sent, queue, () => clock.now);
    const ready = await (await call(`/api/v1/scans/${scan.id}`, { cookie })).json<Scan>();
    expect(fakes.olSearchCalls.map((params) => params.has("author"))).toEqual([true, false]);
    expect(ready.items[0]?.match?.work.title).toBe("The Courage to Be Disliked");
    expect(ready.items[0]?.status).not.toBe("unmatched");
  });

  it("E-2.5 flags a match already on the member's shelf as a duplicate", async () => {
    const { upload, sent, queue, clock, call, cookie, user } = await setup();
    const workId = newId("wrk", T0);
    await db.insert(works).values({
      id: workId,
      olWorkKey: "/works/OL9100W",
      title: "Piranesi",
      authors: ["Susanna Clarke"],
      authorDisplay: "Susanna Clarke",
      coverId: 7,
      normTitle: "piranesi",
      normKey: "piranesi|clarke",
      slug: "piranesi",
      source: "openlibrary",
      fetchedAt: T0,
      createdAt: T0,
      updatedAt: T0,
    });
    await db.insert(copies).values({
      id: newId("cpy", T0),
      ownerId: user.id,
      workId,
      ownerFsa: "M5V",
      addedVia: "search",
      createdAt: T0,
      updatedAt: T0,
    });
    fakes.gemini.push({ kind: "books", books: [book("Piranesi", "Susanna Clarke", 1, 1)] });
    const scan = await (await upload()).json<Scan>();
    await drainJobs(sent, queue, () => clock.now);
    const ready = await (await call(`/api/v1/scans/${scan.id}`, { cookie })).json<Scan>();
    expect(ready.items[0]?.status).toBe("matched");
    expect(ready.items[0]?.isDuplicate).toBe(true);
    // Matched from the D1 cache: no Open Library call was needed.
    expect(fakes.olSearchCalls).toHaveLength(0);
  });

  it("FR-SCAN-08 splits more than 10 detections into jobs of 10", async () => {
    const { upload, sent } = await setup();
    fakes.gemini.push({
      kind: "books",
      books: Array.from({ length: 23 }, (_, i) => book(`Unknown Title ${i}`, null, 1, i + 1)),
    });
    await upload();
    expect(
      sent.map((message) => message.type === "scan.resolve" && message.itemIds.length),
    ).toEqual([10, 10, 3]);
  });

  it("E-2.11 keeps the first 80 detections by row then position", async () => {
    const { upload } = await setup();
    const books = Array.from({ length: 90 }, (_, i) =>
      book(`Title ${i}`, null, 2 - (i % 2), Math.floor(i / 2) + 1),
    );
    fakes.gemini.push({ kind: "books", books });
    const scan = await (await upload()).json<Scan>();
    expect(scan.detectedCount).toBe(80);
    expect(scan.items).toHaveLength(80);
    // All 45 top-row books come first, then 35 from row 2.
    expect(scan.items.filter((item) => item.row === 1)).toHaveLength(45);
    expect(scan.items[44]?.row).toBe(1);
    expect(scan.items[45]?.row).toBe(2);
    expect(scan.items.slice(0, 45).map((item) => item.orderInRow)).toEqual(
      Array.from({ length: 45 }, (_, i) => i + 1),
    );
  });
});

describe("Scan failures and limits", () => {
  it("E-2.2 zero detections finish as ready with no quota used", async () => {
    const { upload, call, cookie, sent } = await setup();
    fakes.gemini.push({ kind: "books", quality: "blurry", books: [] });
    const scan = await (await upload()).json<Scan>();
    expect(scan.status).toBe("ready");
    expect(scan.imageQuality).toBe("blurry");
    expect(scan.detectedCount).toBe(0);
    expect(sent).toHaveLength(0);
    const quota = await (await call("/api/v1/scans/quota", { cookie })).json<{
      usedToday: number;
    }>();
    expect(quota.usedToday).toBe(0);
  });

  it("E-2.10 a safety block is treated as zero detections", async () => {
    const { upload } = await setup();
    fakes.gemini.push({ kind: "blocked" });
    const scan = await (await upload()).json<Scan>();
    expect(scan.status).toBe("ready");
    expect(scan.detectedCount).toBe(0);
    expect(scan.imageQuality).toBe("no_books");
  });

  it("E-2.8 FR-SCAN-05 retries once, then fails without using quota", async () => {
    const { upload, call, cookie, clock } = await setup();
    fakes.gemini.push({ kind: "status", status: 503 }, { kind: "timeout" });
    const res = await upload();
    expect(res.status).toBe(502);
    const body = await res.json<{ error: { code: string; details: { scanId: string } } }>();
    expect(body.error.code).toBe("AI_FAILED");
    expect(fakes.geminiBodies).toHaveLength(2);
    const scan = await db.select().from(scans).where(eq(scans.id, body.error.details.scanId)).get();
    expect(scan?.status).toBe("failed");
    expect(scan?.countsTowardQuota).toBe(false);
    const quota = await (await call("/api/v1/scans/quota", { cookie })).json<{
      usedToday: number;
    }>();
    expect(quota.usedToday).toBe(0);
    // Both attempts counted against the platform budget (§6.11.8).
    const counter = await db
      .select()
      .from(dailyCounters)
      .where(
        sql`${dailyCounters.day} = ${dayBucket(clock.now)} AND ${dailyCounters.key} = 'ai_requests'`,
      )
      .get();
    expect(counter?.count).toBeGreaterThanOrEqual(2);
  });

  it("FR-SCAN-05 recovers when the retry returns valid JSON", async () => {
    const { upload } = await setup();
    fakes.gemini.push(
      { kind: "invalid-json" },
      { kind: "books", books: [book("Emma", "Jane Austen", 1, 1)] },
    );
    const res = await upload();
    expect(res.status).toBe(202);
    expect((await res.json<Scan>()).detectedCount).toBe(1);
  });

  it("E-2.6 FR-SCAN-04 refuses once the daily quota is used, with resetsAt", async () => {
    const { upload, user } = await setup();
    await db.insert(scans).values(
      Array.from({ length: 5 }, () => ({
        id: newId("scn", T0),
        ownerId: user.id,
        shelfLabel: "Old",
        status: "ready" as const,
        countsTowardQuota: true,
        createdAt: T0 - MINUTE_MS,
        updatedAt: T0,
      })),
    );
    const res = await upload();
    expect(res.status).toBe(429);
    const body = await res.json<{ error: { code: string; details: { resetsAt: string } } }>();
    expect(body.error.code).toBe("SCAN_QUOTA_EXCEEDED");
    expect(body.error.details.resetsAt).toBe(new Date((dayBucket(T0) + 1) * DAY_MS).toISOString());
    expect(fakes.geminiBodies).toHaveLength(0);
  });

  it("E-2.7 refuses when the platform AI budget is used up", async () => {
    const { upload, call, cookie } = await setup();
    await db
      .insert(dailyCounters)
      .values({ day: dayBucket(T0), key: "ai_requests", count: 200 })
      .onConflictDoUpdate({ target: [dailyCounters.day, dailyCounters.key], set: { count: 200 } });
    const res = await upload();
    expect(res.status).toBe(503);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("AI_BUDGET_EXHAUSTED");
    expect(fakes.geminiBodies).toHaveLength(0);
    const quota = await (await call("/api/v1/scans/quota", { cookie })).json<{
      globalAvailable: boolean;
    }>();
    expect(quota.globalAvailable).toBe(false);
    await db.delete(dailyCounters).where(eq(dailyCounters.day, dayBucket(T0)));
  });

  it("§6.6 RL_SCAN allows 3 uploads per minute per member", async () => {
    const { upload } = await setup();
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await upload()).status);
    expect(statuses).toEqual([202, 202, 202, 429]);
  });
});

describe("Scan lists, ownership and expiry", () => {
  it("E-2.12 unconfirmed ready scans are listed as unfinished", async () => {
    const { upload, call, cookie } = await setup();
    fakes.gemini.push({ kind: "books", quality: "no_books", books: [] });
    const scan = await (await upload()).json<Scan>();
    const list = await (await call("/api/v1/scans", { cookie })).json<{
      items: { id: string }[];
      nextCursor: string | null;
    }>();
    expect(list.items.map((item) => item.id)).toContain(scan.id);
  });

  it("§4.6 another member's scan is 404", async () => {
    const { upload, call } = await setup();
    const scan = await (await upload()).json<Scan>();
    const stranger = await seedUser("member");
    const res = await call(`/api/v1/scans/${scan.id}`, { cookie: await sessionFor(stranger) });
    expect(res.status).toBe(404);
  });

  it("§4.8 the 15-minute cron fails scans stuck in extracting for over 10 minutes", async () => {
    const { user } = await setup();
    const stuck = newId("scn", T0);
    const fresh = newId("scn", T0);
    await db.insert(scans).values([
      {
        id: stuck,
        ownerId: user.id,
        shelfLabel: "A",
        status: "extracting",
        createdAt: T0 - 11 * MINUTE_MS,
        updatedAt: T0,
      },
      {
        id: fresh,
        ownerId: user.id,
        shelfLabel: "B",
        status: "extracting",
        createdAt: T0 - 5 * MINUTE_MS,
        updatedAt: T0,
      },
    ]);
    await handleScheduled({ cron: "*/15 * * * *", scheduledTime: T0 }, env);
    expect((await db.select().from(scans).where(eq(scans.id, stuck)).get())?.status).toBe("failed");
    expect((await db.select().from(scans).where(eq(scans.id, fresh)).get())?.status).toBe(
      "extracting",
    );
  });
});

describe("FR-SCAN-07 photos are never stored or logged", () => {
  it("FR-SCAN-07 keeps image bytes out of D1 and logs", async () => {
    const { upload, logs } = await setup();
    const bytes = jpegBytes(4096);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const base64 = btoa(binary);
    fakes.gemini.push({ kind: "books", books: [book("Emma", "Jane Austen", 1, 1)] });
    expect((await upload(bytes)).status).toBe(202);
    // The photo was sent to Gemini…
    expect(fakes.geminiBodies[0]).toContain(base64.slice(0, 200));
    // …but no table row and no log line carries any part of it.
    const needle = base64.slice(100, 160);
    for (const table of [
      "scans",
      "scan_items",
      "works",
      "copies",
      "daily_counters",
      "idempotency_keys",
    ]) {
      const rows = await env.DB.prepare(`SELECT * FROM ${table}`).all();
      expect(JSON.stringify(rows.results)).not.toContain(needle);
    }
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toContain(needle);
  });
});

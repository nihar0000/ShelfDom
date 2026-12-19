/**
 * Tales and affiliate links (SPEC.md §2.3.17 FR-TALE-01 to 08, §2.3.21
 * FR-AFF-01 to 03, §4.7.6, §4.7.17, §13.3).
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, dayBucket } from "../../src/shared/dates.ts";
import type { BookDetail } from "../../src/shared/schemas/library.ts";
import type { Tale } from "../../src/shared/schemas/tales.ts";
import { dailyCounters, reports, tales } from "../../src/worker/db/schema.ts";
import { TALE_RETRY_HINT } from "../../src/worker/services/ai/tale-writer.ts";
import { type CatalogFakes, catalogFakes, drainJobs, seedWork } from "./catalog-fakes.ts";
import { db, T0 } from "./helpers.ts";
import { errorCode, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const AUTHOR = "Mara Quillfeather";
const BACKSTORY = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ");
const GOOD_TALE = {
  insufficient: false,
  hook: "A lighthouse keeper's daughter finds a map in the fog.",
  facts: [
    "It was first published in 1951. [1]",
    "The author wrote it on a ferry. [2]",
    "It was translated into French. [2]",
  ],
  backstory: BACKSTORY,
};

let seq = 0;
/** A work with an Open Library description and a matching Wikipedia page. */
async function taleWork(options: { description?: string | null; wiki?: boolean } = {}) {
  seq += 1;
  const title = `Harbour of Fog ${seq} ${Math.random().toString(36).slice(2, 7)}`;
  const workId = await seedWork(title, AUTHOR, {
    description:
      options.description === undefined ? "A quiet novel set on a coast." : options.description,
  });
  if (options.wiki !== false) {
    const key = `${title.replace(/ /g, "_")}_(novel)`;
    fakes.wikiSearch = () => [{ key, title: `${title} (novel)` }];
    fakes.wikiSummaries[key] = {
      title: `${title} (novel)`,
      extract: `${title} is a 1951 novel by ${AUTHOR}, written on a ferry.`,
    };
  }
  return workId;
}

describe("Tales", () => {
  it("FR-TALE-07 visitors can read but not request; an unknown Tale is a 404", async () => {
    const { call } = marketplaceApp();
    const workId = await taleWork();
    const read = await call(`/api/v1/books/${workId}/tale`);
    expect(read.status).toBe(404);
    expect(await errorCode(read)).toBe("TALE_NOT_FOUND");
    const request = await call(`/api/v1/books/${workId}/tale`, { method: "POST" });
    expect(request.status).toBe(401);
  });

  it("FR-TALE-01 FR-TALE-02 FR-TALE-04 writes a Tale only from the two sources", async () => {
    const { actor, call, sent, queue, clock } = marketplaceApp();
    const member = await actor();
    const workId = await taleWork();
    fakes.gemini.push({ kind: "json", value: GOOD_TALE });

    const res = await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    expect(res.status).toBe(202);
    expect(await res.json<Tale>()).toMatchObject({ status: "generating", hook: null });
    expect(sent).toContainEqual({ type: "tale.generate", v: 1, workId });
    await drainJobs(sent, queue, () => clock.now);

    const tale = await (await call(`/api/v1/books/${workId}/tale`)).json<Tale>();
    expect(tale).toMatchObject({ status: "ready", hook: GOOD_TALE.hook, facts: GOOD_TALE.facts });
    expect(tale.sources.map((source) => source.licence)).toEqual(["Open Library", "CC BY-SA 4.0"]);
    expect(tale.sources[1]?.url).toContain("en.wikipedia.org/wiki/");
    const prompt = fakes.geminiBodies[0] ?? "";
    expect(prompt).toContain("Use ONLY the facts in SOURCES");
    expect(prompt).toContain("A quiet novel set on a coast.");
    expect(prompt).toContain(`novel by ${AUTHOR}`);

    // FR-TALE-03: cached; asking again doesn't call the model.
    const again = await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    expect(again.status).toBe(200);
    expect(fakes.geminiBodies).toHaveLength(1);
    const detail = await (await call(`/api/v1/books/${workId}`)).json<BookDetail>();
    expect(detail.taleStatus).toBe("ready");
  });

  it("FR-TALE-02 thin sources make the Tale unavailable for 30 days", async () => {
    const { actor, sent, queue, clock } = marketplaceApp();
    const member = await actor();
    const workId = await taleWork();
    fakes.gemini.push({ kind: "json", value: { insufficient: true } });
    await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    await drainJobs(sent, queue, () => clock.now);

    const tale = await (await member.req(`/api/v1/books/${workId}/tale`)).json<Tale>();
    expect(tale).toMatchObject({ status: "unavailable", hook: null, facts: [], sources: [] });
    expect(Date.parse(tale.retryAfter ?? "")).toBe(T0 + 30 * DAY_MS);
    const early = await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    expect(early.status).toBe(409);
    expect(await errorCode(early)).toBe("TALE_RETRY_LATER");

    // 30 days on (moved in the data, so the member's session stays valid).
    await db
      .update(tales)
      .set({ retryAfter: T0 - 1 })
      .where(eq(tales.workId, workId));
    const later = await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    expect(later.status).toBe(202);
  });

  it("§13.3 a fact citing a missing source fails; the retry says so; two failures → unavailable", async () => {
    const { actor, sent, queue, clock } = marketplaceApp();
    const member = await actor();
    const workId = await taleWork({ description: null }); // only Wikipedia, so [1] is not allowed
    fakes.gemini.push({ kind: "json", value: GOOD_TALE }, { kind: "json", value: GOOD_TALE });
    await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    await drainJobs(sent, queue, () => clock.now);

    expect(fakes.geminiBodies).toHaveLength(2);
    expect(fakes.geminiBodies[0]).not.toContain(TALE_RETRY_HINT);
    expect(fakes.geminiBodies[1]).toContain(TALE_RETRY_HINT);
    const tale = await (await member.req(`/api/v1/books/${workId}/tale`)).json<Tale>();
    expect(tale.status).toBe("unavailable");
  });

  it("FR-TALE-01 a Wikipedia page that doesn't name the author is rejected; no sources, no AI call", async () => {
    const { actor, sent, queue, clock } = marketplaceApp();
    const member = await actor();
    const workId = await taleWork({ description: null, wiki: false });
    fakes.wikiSearch = () => [{ key: "Other_page", title: "Unrelated Harbour" }];
    await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    await drainJobs(sent, queue, () => clock.now);
    expect(fakes.geminiBodies).toHaveLength(0);
    const tale = await (await member.req(`/api/v1/books/${workId}/tale`)).json<Tale>();
    expect(tale.status).toBe("unavailable");
  });

  it("FR-TALE-08 no AI budget left means no request", async () => {
    const { actor } = marketplaceApp();
    const member = await actor();
    const workId = await taleWork();
    await db
      .insert(dailyCounters)
      .values({ day: dayBucket(T0), key: "ai_requests", count: 1_000_000 })
      .onConflictDoUpdate({
        target: [dailyCounters.day, dailyCounters.key],
        set: { count: 1_000_000 },
      });
    const res = await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("AI_BUDGET_EXHAUSTED");
    await db.delete(dailyCounters).where(eq(dailyCounters.key, "ai_requests"));
  });
});

describe("Tale reports", () => {
  it("SPEC-1.0.8 FR-SAFE-01 FR-TALE-03 a member reports a ready Tale once while it's open", async () => {
    const { actor, call, sent, queue, clock } = marketplaceApp();
    const member = await actor();
    const workId = await taleWork();
    const path = `/api/v1/books/${workId}/tale/report`;
    const body = { reason: "inaccurate", details: "The year is wrong." };

    // Nothing to report until the Tale is ready.
    const early = await member.req(path, { method: "POST", body });
    expect(early.status).toBe(404);
    expect(await errorCode(early)).toBe("TALE_NOT_FOUND");

    fakes.gemini.push({ kind: "json", value: GOOD_TALE });
    await member.req(`/api/v1/books/${workId}/tale`, { method: "POST" });
    await drainJobs(sent, queue, () => clock.now);

    expect((await call(path, { method: "POST", body })).status).toBe(401);
    expect((await member.req(path, { method: "POST", body: { reason: "spam" } })).status).toBe(400);
    expect((await member.req(path, { method: "POST", body })).status).toBe(202);
    expect((await member.req(path, { method: "POST", body })).status).toBe(202);

    const rows = await db.select().from(reports).where(eq(reports.targetId, workId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      targetType: "tale",
      targetUserId: null,
      reason: "inaccurate",
      details: "The year is wrong.",
      status: "open",
    });
    const tale = await db.select().from(tales).where(eq(tales.workId, workId)).get();
    expect(tale?.reportCount).toBe(1);

    // The general report endpoint still refuses Tale targets.
    const general = await member.req("/api/v1/reports", {
      method: "POST",
      body: { targetType: "tale", targetId: workId, reason: "other" },
    });
    expect(general.status).toBe(400);
  });
});

const AFFILIATE_ENV = {
  AFFILIATE_ENABLED: "true",
  AFFILIATE_INDIGO_URL_TEMPLATE: "https://indigo.example/search?q={query}&aff=shelfdom",
  AFFILIATE_AMAZON_TAG: "shelfdom-20",
};

describe("Affiliate links", () => {
  it("FR-AFF-01 FR-AFF-02 are absent and /go is a 404 when disabled", async () => {
    const { actor, call } = marketplaceApp();
    const member = await actor();
    const workId = await seedWork("Unlisted Book", "Ann Author");
    const detail = await (await member.req(`/api/v1/books/${workId}`)).json<BookDetail>();
    expect(detail.affiliate).toBeNull();
    expect((await call(`/go/indigo/${workId}`)).status).toBe(404);
  });

  it("FR-AFF-01 FR-AFF-02 list configured retailers and redirect through /go with a daily count", async () => {
    const { actor, call, clock } = marketplaceApp(AFFILIATE_ENV);
    const member = await actor();
    const workId = await seedWork("Unlisted Treasure", "Ann Author");
    const detail = await (await member.req(`/api/v1/books/${workId}`)).json<BookDetail>();
    expect(detail.affiliate).toEqual([
      { retailer: "indigo", label: "Indigo", href: `/go/indigo/${workId}` },
      { retailer: "amazon_ca", label: "Amazon.ca", href: `/go/amazon_ca/${workId}` },
    ]);

    const go = await call(`/go/indigo/${workId}`);
    expect(go.status).toBe(302);
    expect(go.headers.get("Location")).toBe(
      "https://indigo.example/search?q=Unlisted%20Treasure%20Ann%20Author&aff=shelfdom",
    );
    expect(go.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(go.headers.get("X-Robots-Tag")).toBe("noindex");
    const amazon = await call(`/go/amazon_ca/${workId}`);
    expect(amazon.headers.get("Location")).toContain("tag=shelfdom-20");
    expect((await call(`/go/kobo/${workId}`)).status).toBe(404);
    expect((await call(`/go/nowhere/${workId}`)).status).toBe(404);

    const counter = await db
      .select()
      .from(dailyCounters)
      .where(eq(dailyCounters.key, "affiliate_click:indigo"))
      .get();
    expect(counter).toMatchObject({ day: dayBucket(clock.now), count: 1 });
  });

  it("FR-AFF-01 are hidden when a copy is listed within the viewer's radius", async () => {
    const { actor } = marketplaceApp(AFFILIATE_ENV);
    const member = await actor();
    const seller = await actor();
    const workId = await seedWork("Nearby Listed", "Ann Author");
    await seedCopy(seller.user, workId);
    const detail = await (await member.req(`/api/v1/books/${workId}`)).json<BookDetail>();
    expect(detail.nearby?.listingCount).toBe(1);
    expect(detail.affiliate).toBeNull();
  });
});

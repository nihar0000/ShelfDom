/**
 * The Crest (SPEC.md §2.3.16 FR-CREST-02 to 07, §4.7.4, §4.8 crest jobs and
 * the maintenance cron).
 */
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CREST_PERCENTILE_MIN_MEMBERS } from "../../src/shared/crest.ts";
import { DAY_MS } from "../../src/shared/dates.ts";
import type { Crest } from "../../src/shared/schemas/crest.ts";
import { maintenance } from "../../src/worker/cron/maintenance.ts";
import { notifications, sessions, userStats, users } from "../../src/worker/db/schema.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { recomputeCrests, recomputePercentiles } from "../../src/worker/services/crest.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, seedUser, T0 } from "./helpers.ts";
import { type Actor, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const silentLogger = createLogger({}, { sink: () => {} });

/** `count` private copies, each of a new work with the given rarity. */
async function shelve(owner: Actor["user"], rarities: number[]) {
  const copies = [];
  for (const [index, rarity] of rarities.entries()) {
    const work = await seedWork(`Crest Work ${index} ${Math.random()}`, "A", { rarity });
    copies.push(await seedCopy(owner, work, { visibility: "private" }));
  }
  return copies;
}

async function crestOf(actor: Actor): Promise<Crest> {
  const res = await actor.req("/api/v1/me/crest");
  expect(res.status).toBe(200);
  return res.json<Crest>();
}

describe("GET /me/crest", () => {
  it("FR-CREST-02 FR-CREST-03 counts eligible works once and needs 10 of them", async () => {
    const { actor } = marketplaceApp();
    const member = await actor();
    const copies = await shelve(member.user, Array(9).fill(0.2));
    // Not eligible: a second copy of a work, a sold copy, a removed copy and an unknown rarity.
    const firstWorkId = copies[0]?.workId as string;
    await seedCopy(member.user, firstWorkId, { visibility: "private" });
    await seedCopy(member.user, await seedWork("Sold", "A", { rarity: 0.9 }), {
      availability: "sold",
    });
    await seedCopy(member.user, await seedWork("Gone", "A", { rarity: 0.9 }), {
      availability: "removed",
    });
    await seedCopy(member.user, await seedWork("Unknown", "A"), { visibility: "private" });

    const before = await crestOf(member);
    expect(before).toMatchObject({
      eligible: false,
      eligibleWorks: 9,
      worksNeeded: 1,
      score: null,
      tier: null,
      percentile: null,
    });

    await shelve(member.user, [0.2]);
    await db.update(users).set({ crestDirty: true }).where(eq(users.id, member.user.id));
    const after = await crestOf(member);
    expect(after).toMatchObject({
      eligible: true,
      eligibleWorks: 10,
      worksNeeded: 0,
      tier: "baron",
    });
    expect(after.score).toBeCloseTo(0.2);
    expect(after.nextTier).toEqual({ tier: "duke", threshold: 0.22 });
  });

  it("FR-CREST-06 shows the 3 rarest finds", async () => {
    const { actor } = marketplaceApp();
    const member = await actor();
    await shelve(member.user, [0.05, 0.6, 0.1, 0.5, 0.1, 0.1, 0.4, 0.1, 0.1, 0.1]);
    const crest = await crestOf(member);
    expect(crest.rarestFinds).toHaveLength(3);
    expect(crest.rarestFinds.map((work) => work.rarity)).toEqual([0.6, 0.5, 0.4]);
  });

  it("FR-CREST-07 library changes mark the Crest dirty; a tier rise notifies once", async () => {
    const { actor, queue } = marketplaceApp();
    const member = await actor();
    await shelve(member.user, Array(10).fill(0.12));
    expect((await crestOf(member)).tier).toBe("knight");
    const tierUps = async () =>
      (
        await db
          .select()
          .from(notifications)
          .where(
            and(eq(notifications.userId, member.user.id), eq(notifications.type, "crest_tier_up")),
          )
      ).length;
    expect(await tierUps()).toBe(1);

    // Adding a book through the API sets crest_dirty (FR-CREST-07).
    const rare = await seedWork("Rare Folio", "A", { rarity: 0.95 });
    const added = await member.req("/api/v1/library", {
      method: "POST",
      body: { workId: rare, visibility: "private", addedVia: "search" },
    });
    expect(added.status).toBe(201);
    expect(
      (await db.select().from(users).where(eq(users.id, member.user.id)).get())?.crestDirty,
    ).toBe(true);
    const risen = await crestOf(member);
    expect(risen.tier).toBe("baron"); // (0.95 + 10 × 0.12) / 11 ≈ 0.195
    expect(risen.score).toBeCloseTo((0.95 + 10 * 0.12) / 11);

    expect(await tierUps()).toBe(2);

    // A recompute with no change sends nothing new.
    await recomputeCrests(db, queue, [member.user.id], T0);
    expect(await tierUps()).toBe(2);
  });
});

describe("crest.percentiles", () => {
  it("FR-CREST-05 percentiles appear only once 200 members have a score", async () => {
    const seedScores = async (count: number, start: number) => {
      for (let i = 0; i < count; i += 1) {
        const user = await seedUser("member");
        await db.insert(userStats).values({
          userId: user.id,
          eligibleWorks: 10,
          crestScore: (start + i) / 1000,
          crestTier: "squire",
          computedAt: T0,
        });
      }
    };
    const scored = async () =>
      (
        await db.all<{ n: number }>(
          sql`SELECT COUNT(*) AS n FROM user_stats WHERE crest_score IS NOT NULL`,
        )
      )[0]?.n ?? 0;
    const before = await scored();
    const missing = Math.max(0, CREST_PERCENTILE_MIN_MEMBERS - before - 1);
    await seedScores(missing, 0);
    await recomputePercentiles(db);
    const under = await db.all<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM user_stats WHERE crest_percentile IS NOT NULL`,
    );
    expect(under[0]?.n).toBe(0);

    await seedScores(1, 999);
    await recomputePercentiles(db);
    const top = await db
      .select({ percentile: userStats.crestPercentile })
      .from(userStats)
      .where(eq(userStats.crestScore, 0.999))
      .get();
    expect(top?.percentile).toBeGreaterThanOrEqual(99);
    const bottom = await db.all<{ p: number | null }>(
      sql`SELECT crest_percentile AS p FROM user_stats WHERE crest_score IS NOT NULL ORDER BY crest_score LIMIT 1`,
    );
    expect(bottom[0]?.p).toBe(0);
    // Seeds about 200 members one by one, which can pass 5 s on a busy machine.
  }, 30_000);
});

describe("maintenance cron", () => {
  it("§4.8 deletes expired sessions and queues Crest recomputes for dirty members", async () => {
    const { actor, sent, queue } = marketplaceApp();
    const member = await actor();
    await db.update(users).set({ crestDirty: true }).where(eq(users.id, member.user.id));
    const stale = await seedUser("member");
    await db.insert(sessions).values({
      id: "stale-session-hash",
      userId: stale.id,
      userAgent: "test",
      createdAt: T0 - 60 * DAY_MS,
      lastSeenAt: T0 - 60 * DAY_MS,
      expiresAt: T0 - DAY_MS,
    } as typeof sessions.$inferInsert);

    await maintenance(db, queue, T0, silentLogger);
    expect(
      await db.select().from(sessions).where(eq(sessions.id, "stale-session-hash")).get(),
    ).toBeUndefined();
    const recompute = sent.filter((job) => job.type === "crest.recompute");
    expect(
      recompute.flatMap((job) => (job.type === "crest.recompute" ? job.userIds : [])),
    ).toContain(member.user.id);
    expect(
      recompute.every((job) => job.type === "crest.recompute" && job.userIds.length <= 25),
    ).toBe(true);
    expect(sent.some((job) => job.type === "crest.percentiles")).toBe(true);
  });
});

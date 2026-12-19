/**
 * The Crest (SPEC.md §2.3.16, FR-CREST-02 to 07, §4.8 `crest.recompute` and
 * `crest.percentiles`). One query computes up to 25 members; the results,
 * the dirty flags and any tier-up notices are written in one batch.
 */
import { eq, inArray, sql } from "drizzle-orm";
import {
  CREST_MIN_WORKS,
  CREST_PERCENTILE_MIN_MEMBERS,
  CREST_TOP_WORKS,
  crestScore,
  crestTier,
  nextCrestTier,
  tierRank,
} from "../../shared/crest.ts";
import { toIso } from "../../shared/dates.ts";
import type { CrestTier } from "../../shared/enums.ts";
import type { Crest } from "../../shared/schemas/crest.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import { userStats, users, works } from "../db/schema.ts";
import { inList } from "../db/sql.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { toWorkDto } from "./catalog/works-repo.ts";
import { type NewNotification, notificationStatements, queueJobs } from "./notifications.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;
type UserRow = typeof users.$inferSelect;

/** §4.8: `crest.recompute` carries at most this many members. */
export const CREST_RECOMPUTE_BATCH = 25;
/** FR-CREST-06: rarest finds shown on the Crest. */
const RAREST_FINDS = 3;

interface Computed {
  eligibleWorks: number;
  score: number | null;
  tier: CrestTier | null;
  rarestWorkIds: string[];
}

/** FR-CREST-02 and 03 for several members in one query (window functions, no N+1). */
async function computeScores(db: Db, userIds: readonly string[]): Promise<Map<string, Computed>> {
  const rows = await db.all<{ owner_id: string; work_id: string; rarity: number; cnt: number }>(sql`
    SELECT owner_id, work_id, rarity, cnt FROM (
      SELECT e.owner_id, e.work_id, w.rarity,
        ROW_NUMBER() OVER (PARTITION BY e.owner_id ORDER BY w.rarity DESC, w.id) AS rn,
        COUNT(*) OVER (PARTITION BY e.owner_id) AS cnt
      FROM (
        SELECT DISTINCT owner_id, work_id FROM copies
        WHERE ${inList(sql.raw("owner_id"), userIds)}
          AND availability NOT IN ('sold', 'traded', 'removed')
      ) AS e
      JOIN works AS w ON w.id = e.work_id
      WHERE w.rarity IS NOT NULL
    ) WHERE rn <= ${CREST_TOP_WORKS}
    ORDER BY owner_id, rn`);
  const grouped = new Map<string, { cnt: number; ids: string[]; rarities: number[] }>();
  for (const row of rows) {
    const entry = grouped.get(row.owner_id) ?? { cnt: row.cnt, ids: [], rarities: [] };
    entry.ids.push(row.work_id);
    entry.rarities.push(row.rarity);
    grouped.set(row.owner_id, entry);
  }
  const result = new Map<string, Computed>();
  for (const userId of userIds) {
    const entry = grouped.get(userId);
    // Fewer than 10 eligible works means fewer than 10 rows, so `crestScore` returns null.
    const score = entry && entry.cnt >= CREST_MIN_WORKS ? crestScore(entry.rarities) : null;
    result.set(userId, {
      eligibleWorks: entry?.cnt ?? 0,
      score,
      tier: score === null ? null : crestTier(score),
      rarestWorkIds: entry?.ids.slice(0, RAREST_FINDS) ?? [],
    });
  }
  return result;
}

/** `crest.recompute` (FR-CREST-07): store scores, clear the dirty flag, announce tier rises. */
export async function recomputeCrests(
  db: Db,
  jobs: Queue<JobMessage>,
  userIds: readonly string[],
  now: number,
): Promise<void> {
  const ids = [...new Set(userIds)].slice(0, CREST_RECOMPUTE_BATCH);
  if (ids.length === 0) return;
  const [computed, previous] = await Promise.all([
    computeScores(db, ids),
    db
      .select({ userId: userStats.userId, tier: userStats.crestTier })
      .from(userStats)
      .where(inArray(userStats.userId, ids)),
  ]);
  const oldTier = new Map(previous.map((row) => [row.userId, row.tier]));
  const rises: NewNotification[] = [];
  const upserts = ids.map((userId) => {
    const next = computed.get(userId) as Computed;
    if (next.tier && tierRank(next.tier) > tierRank(oldTier.get(userId) ?? null)) {
      rises.push({
        userId,
        type: "crest_tier_up",
        data: { tier: next.tier },
        push: false,
      });
    }
    return db
      .insert(userStats)
      .values({
        userId,
        eligibleWorks: next.eligibleWorks,
        crestScore: next.score,
        crestTier: next.tier,
        rarestWorkIds: next.rarestWorkIds,
        computedAt: now,
      })
      .onConflictDoUpdate({
        target: userStats.userId,
        set: {
          eligibleWorks: next.eligibleWorks,
          crestScore: next.score,
          crestTier: next.tier,
          rarestWorkIds: next.rarestWorkIds,
          // A member who loses their score also loses their percentile.
          ...(next.score === null ? { crestPercentile: null } : {}),
          computedAt: now,
        },
      });
  });
  const notices = notificationStatements(db, rises, now);
  await runBatch(db, [
    ...upserts,
    db.update(users).set({ crestDirty: false }).where(inArray(users.id, ids)),
    ...notices.statements,
  ]);
  await queueJobs(jobs, notices.pushes);
}

/**
 * `crest.percentiles` (FR-CREST-05): "rarer than X%" is the share of scored
 * members with a lower score, set only once 200 members have a score.
 */
export async function recomputePercentiles(db: Db): Promise<void> {
  await db.run(sql`
    UPDATE user_stats SET crest_percentile = CASE
      WHEN crest_score IS NOT NULL
        AND (SELECT COUNT(*) FROM user_stats WHERE crest_score IS NOT NULL) >= ${CREST_PERCENTILE_MIN_MEMBERS}
      THEN CAST(100 * (SELECT COUNT(*) FROM user_stats AS s WHERE s.crest_score < user_stats.crest_score)
        / (SELECT COUNT(*) FROM user_stats WHERE crest_score IS NOT NULL) AS INTEGER)
      ELSE NULL END`);
}

/** Members whose Crest needs recomputing, for the maintenance cron. */
export async function dirtyCrestMembers(db: Db, limit: number): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.crestDirty} = 1 AND ${users.status} = 'active'`)
    .limit(limit);
  return rows.map((row) => row.id);
}

/** `GET /me/crest` (§4.7.4): recomputed first when the library has changed. */
export async function getCrest(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  now: number,
): Promise<Crest> {
  if (user.crestDirty) await recomputeCrests(db, jobs, [user.id], now);
  const stat = await db.select().from(userStats).where(eq(userStats.userId, user.id)).get();
  const rarestIds = stat?.rarestWorkIds ?? [];
  const finds =
    rarestIds.length > 0 ? await db.select().from(works).where(inArray(works.id, rarestIds)) : [];
  const byId = new Map(finds.map((work) => [work.id, work]));
  const score = stat?.crestScore ?? null;
  const eligibleWorks = stat?.eligibleWorks ?? 0;
  return {
    eligible: score !== null,
    eligibleWorks,
    worksNeeded: Math.max(0, CREST_MIN_WORKS - eligibleWorks),
    score,
    tier: stat?.crestTier ?? null,
    nextTier: score === null ? null : nextCrestTier(score),
    percentile: score === null ? null : (stat?.crestPercentile ?? null),
    rarestFinds: rarestIds.flatMap((id) => {
      const work = byId.get(id);
      return work ? [toWorkDto(config, work)] : [];
    }),
    computedAt: stat ? toIso(stat.computedAt) : null,
  };
}

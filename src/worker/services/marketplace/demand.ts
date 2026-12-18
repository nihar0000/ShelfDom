/**
 * Seller demand signals (SPEC.md FR-DEM-01 to 05). Counts only: who wants a
 * book is never revealed (FR-DEM-04).
 */
import { and, count, countDistinct, eq, gte, inArray, sql } from "drizzle-orm";
import { dayBucket } from "../../../shared/dates.ts";
import { demandLevel } from "../../../shared/demand.ts";
import { fsaDistanceKm } from "../../../shared/geo/fsa.ts";
import type { Copy } from "../../../shared/schemas/library.ts";
import type { DemandSignals, WantedFromShelf } from "../../../shared/schemas/listings.ts";
import type { Db } from "../../db/client.ts";
import {
  copies,
  copyViews,
  editions,
  offers,
  savedCopies,
  users,
  wantedItems,
  works,
} from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { AppError } from "../../lib/app-error.ts";
import { blockedEitherWay } from "../blocks.ts";
import { toCopyDto } from "../library.ts";

/** Keeps every IN list well under D1's 100 bound parameters. */
const CHUNK = 40;
const WANTED_FROM_SHELF_MAX = 10;
const WANTED_FROM_SHELF_SCAN = 200;

export interface DemandOwner {
  id: string;
  fsa: string;
}

async function demandChunk(
  db: Db,
  owner: DemandOwner,
  items: readonly { id: string; workId: string }[],
  blocked: Set<string>,
  now: number,
): Promise<Map<string, DemandSignals>> {
  const copyIds = items.map((item) => item.id);
  const workIds = [...new Set(items.map((item) => item.workId))];
  const firstDay = dayBucket(now) - 6;
  const [wanted, views, saves, open] = await db.batch([
    db
      .select({
        workId: wantedItems.workId,
        userId: wantedItems.userId,
        radiusKm: wantedItems.radiusKm,
        fsa: users.fsa,
      })
      .from(wantedItems)
      .innerJoin(users, eq(users.id, wantedItems.userId))
      .where(
        and(
          inArray(wantedItems.workId, workIds),
          eq(wantedItems.status, "active"),
          eq(users.status, "active"),
        ),
      ),
    db
      .select({ copyId: copyViews.copyId, n: countDistinct(copyViews.viewerId) })
      .from(copyViews)
      .where(and(inArray(copyViews.copyId, copyIds), gte(copyViews.day, firstDay)))
      .groupBy(copyViews.copyId),
    db
      .select({ copyId: savedCopies.copyId, n: count() })
      .from(savedCopies)
      .where(inArray(savedCopies.copyId, copyIds))
      .groupBy(savedCopies.copyId),
    db
      .select({ copyId: offers.copyId, n: count() })
      .from(offers)
      .where(and(inArray(offers.copyId, copyIds), eq(offers.status, "pending")))
      .groupBy(offers.copyId),
  ]);
  const viewsOf = new Map(views.map((row) => [row.copyId, row.n]));
  const savesOf = new Map(saves.map((row) => [row.copyId, row.n]));
  const offersOf = new Map(open.map((row) => [row.copyId, row.n]));
  const result = new Map<string, DemandSignals>();
  for (const item of items) {
    let wantedNearby = 0;
    let wantedCanada = 0;
    for (const entry of wanted) {
      if (entry.workId !== item.workId || entry.userId === owner.id) continue;
      wantedCanada += 1;
      if (blocked.has(entry.userId) || !entry.fsa) continue;
      const distance = fsaDistanceKm(owner.fsa, entry.fsa);
      if (distance !== null && distance <= entry.radiusKm) wantedNearby += 1;
    }
    const counts = {
      wantedNearby,
      wantedCanada,
      views7d: viewsOf.get(item.id) ?? 0,
      saves: savesOf.get(item.id) ?? 0,
      offersOpen: offersOf.get(item.id) ?? 0,
    };
    result.set(item.id, { ...counts, level: demandLevel(counts) });
  }
  return result;
}

/** FR-DEM-01 signals for many of one owner's copies. */
export async function demandForCopies(
  db: Db,
  owner: DemandOwner,
  items: readonly { id: string; workId: string }[],
  now: number,
): Promise<Map<string, DemandSignals>> {
  const result = new Map<string, DemandSignals>();
  if (items.length === 0) return result;
  const blocked = await blockedEitherWay(db, owner.id);
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = await demandChunk(db, owner, items.slice(i, i + CHUNK), blocked, now);
    for (const [id, signals] of chunk) result.set(id, signals);
  }
  return result;
}

/** FR-DEM-03 "Wanted from your shelf": available copies with `wantedNearby ≥ 1`. */
export async function wantedFromShelf(
  db: Db,
  config: Pick<AppConfig, "COVERS_BASE_URL">,
  owner: DemandOwner,
  now: number,
): Promise<WantedFromShelf> {
  const rows = await db
    .select({ copy: copies, work: works, edition: editions })
    .from(copies)
    .innerJoin(works, eq(works.id, copies.workId))
    .leftJoin(editions, eq(editions.id, copies.editionId))
    .where(
      and(
        eq(copies.ownerId, owner.id),
        eq(copies.availability, "available"),
        sql`${copies.workId} IN (SELECT ${wantedItems.workId} FROM ${wantedItems} WHERE ${wantedItems.status} = 'active' AND ${wantedItems.userId} <> ${owner.id})`,
      ),
    )
    .limit(WANTED_FROM_SHELF_SCAN);
  const demand = await demandForCopies(
    db,
    owner,
    rows.map((row) => ({ id: row.copy.id, workId: row.copy.workId })),
    now,
  );
  const items = rows
    .flatMap((row) => {
      const signals = demand.get(row.copy.id);
      return signals && signals.wantedNearby >= 1
        ? [{ copy: { ...toCopyDto(config, row), demandLevel: signals.level }, demand: signals }]
        : [];
    })
    .sort((a, b) => b.demand.wantedNearby - a.demand.wantedNearby)
    .slice(0, WANTED_FROM_SHELF_MAX);
  return { items };
}

/** FR-DEM-05: set `demandLevel` on the owner's available copies. */
export async function withDemandLevels<T extends Copy>(
  db: Db,
  owner: DemandOwner,
  items: T[],
  now: number,
): Promise<T[]> {
  const available = items.filter((item) => item.availability === "available");
  const demand = await demandForCopies(
    db,
    owner,
    available.map((item) => ({ id: item.id, workId: item.work.id })),
    now,
  );
  return items.map((item) => ({ ...item, demandLevel: demand.get(item.id)?.level ?? null }));
}

/** `GET /library/:copyId/demand` (FR-DEM-01) for one of the owner's copies. */
export async function demandForCopy(
  db: Db,
  owner: DemandOwner,
  copyId: string,
  now: number,
): Promise<DemandSignals> {
  const copy = await db
    .select({ id: copies.id, workId: copies.workId, availability: copies.availability })
    .from(copies)
    .where(and(eq(copies.id, copyId), eq(copies.ownerId, owner.id)))
    .get();
  if (!copy || copy.availability === "removed") throw new AppError("NOT_FOUND");
  const signals = (await demandForCopies(db, owner, [copy], now)).get(copy.id);
  if (!signals) throw new AppError("NOT_FOUND");
  return signals;
}

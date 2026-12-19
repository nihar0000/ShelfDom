/**
 * Wanted list (SPEC.md FR-WANT, §4.7.9). Creating or widening an entry returns
 * its current matches and records them as seen without notifying (FR-WANT-05).
 */
import { and, count, desc, eq, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_RADIUS_KM, RADIUS_OPTIONS_KM, WANTED_MAX_ACTIVE } from "../../shared/constants.ts";
import { toIso } from "../../shared/dates.ts";
import { newId } from "../../shared/ids.ts";
import type { Listing } from "../../shared/schemas/listings.ts";
import type {
  CreateWantedInput,
  PatchWantedInput,
  WantedItem,
  WantedListQuery,
} from "../../shared/schemas/wanted.ts";
import type { Db } from "../db/client.ts";
import { type UserRow, wantedItems, works } from "../db/schema.ts";
import { isUniqueViolation } from "../db/sql.ts";
import type { AppConfig } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, encodeCursor, type Page, toPage } from "../lib/pagination.ts";
import { blockedEitherWay } from "./blocks.ts";
import { getWorkRow, toWorkDto, type WorkRow } from "./catalog/works-repo.ts";
import { type ListingRow, listingRowsForWorks, toListings } from "./marketplace/listings.ts";
import { matchDistance, recordSeenMatches } from "./marketplace/wanted-matcher.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;
type WantedRow = typeof wantedItems.$inferSelect;
type Match = { row: ListingRow; distanceKm: number };

function radiusOf(value: number) {
  return (RADIUS_OPTIONS_KM as readonly number[]).includes(value)
    ? (value as (typeof RADIUS_OPTIONS_KM)[number])
    : DEFAULT_RADIUS_KM;
}

function toWantedDto(
  config: CoversConfig,
  entry: WantedRow,
  work: WorkRow,
  matchCount: number,
): WantedItem {
  return {
    id: entry.id,
    work: toWorkDto(config, work),
    maxPriceCents: entry.maxPriceCents,
    radiusKm: radiusOf(entry.radiusKm),
    note: entry.note,
    alertMode: entry.alertMode,
    status: entry.status,
    matchCount,
    createdAt: toIso(entry.createdAt),
  };
}

/** Current matches per entry for one member, nearest first (FR-WANT-04, FR-WANT-06). */
async function currentMatches(
  db: Db,
  user: UserRow,
  entries: readonly WantedRow[],
): Promise<Map<string, Match[]>> {
  const active = entries.filter((entry) => entry.status === "active");
  const result = new Map<string, Match[]>(entries.map((entry) => [entry.id, []]));
  if (active.length === 0) return result;
  const [rows, blocked] = await Promise.all([
    listingRowsForWorks(db, [...new Set(active.map((entry) => entry.workId))]),
    blockedEitherWay(db, user.id),
  ]);
  for (const entry of active) {
    const matches: Match[] = [];
    for (const row of rows) {
      if (row.copy.workId !== entry.workId) continue;
      const distance = matchDistance(
        row.copy,
        { ...entry, userId: user.id, userFsa: user.fsa },
        blocked,
      );
      if (distance !== null) matches.push({ row, distanceKm: distance });
    }
    matches.sort((a, b) => a.distanceKm - b.distanceKm);
    result.set(entry.id, matches);
  }
  return result;
}

async function ownedEntry(db: Db, userId: string, wantedId: string): Promise<WantedRow> {
  const entry = await db
    .select()
    .from(wantedItems)
    .where(and(eq(wantedItems.id, wantedId), eq(wantedItems.userId, userId)))
    .get();
  if (!entry || entry.status === "removed") throw new AppError("NOT_FOUND");
  return entry;
}

/** Record an entry's current matches as seen and return its DTO. */
async function withSeenMatches(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  entry: WantedRow,
  work: WorkRow,
  now: number,
): Promise<WantedItem> {
  const matches = (await currentMatches(db, user, [entry])).get(entry.id) ?? [];
  await recordSeenMatches(
    db,
    matches.map((match) => ({ wantedId: entry.id, copyId: match.row.copy.id })),
    now,
  );
  return toWantedDto(config, entry, work, matches.length);
}

/** `POST /wanted` (FR-WANT-01 to 03, FR-WANT-05). */
export async function createWanted(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  input: CreateWantedInput,
  now: number,
): Promise<WantedItem> {
  const work = await getWorkRow(db, input.workId);
  if (!work) throw new AppError("WORK_NOT_FOUND");
  const [duplicate, active] = await db.batch([
    db
      .select({ id: wantedItems.id })
      .from(wantedItems)
      .where(
        and(
          eq(wantedItems.userId, user.id),
          eq(wantedItems.workId, work.id),
          eq(wantedItems.status, "active"),
        ),
      ),
    db
      .select({ n: count() })
      .from(wantedItems)
      .where(and(eq(wantedItems.userId, user.id), eq(wantedItems.status, "active"))),
  ]);
  if (duplicate.length > 0) throw new AppError("WANTED_DUPLICATE");
  if ((active[0]?.n ?? 0) >= WANTED_MAX_ACTIVE) throw new AppError("WANTED_LIMIT");

  let entry: WantedRow | undefined;
  try {
    [entry] = await db
      .insert(wantedItems)
      .values({
        id: newId("wnt", now),
        userId: user.id,
        workId: work.id,
        maxPriceCents: input.maxPriceCents ?? null,
        radiusKm: input.radiusKm ?? radiusOf(user.defaultRadiusKm),
        note: input.note ? input.note : null,
        alertMode: input.alertMode ?? "instant",
        createdAt: now,
        updatedAt: now,
      })
      .returning();
  } catch (error) {
    // uq_wanted_active: a concurrent request created the same entry first.
    if (isUniqueViolation(error)) throw new AppError("WANTED_DUPLICATE");
    throw error;
  }
  if (!entry) throw new Error("wanted insert returned no row");
  return withSeenMatches(db, config, user, entry, work, now);
}

/** `PATCH /wanted/:id`. Widening the radius or price records the new matches as seen. */
export async function patchWanted(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  wantedId: string,
  input: PatchWantedInput,
  now: number,
): Promise<WantedItem> {
  const entry = await ownedEntry(db, user.id, wantedId);
  const [updated] = await db
    .update(wantedItems)
    .set({
      ...(input.maxPriceCents !== undefined ? { maxPriceCents: input.maxPriceCents } : {}),
      ...(input.radiusKm !== undefined ? { radiusKm: input.radiusKm } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.alertMode !== undefined ? { alertMode: input.alertMode } : {}),
      updatedAt: now,
    })
    .where(eq(wantedItems.id, entry.id))
    .returning();
  const work = await getWorkRow(db, entry.workId);
  if (!updated || !work) throw new AppError("NOT_FOUND");
  return withSeenMatches(db, config, user, updated, work, now);
}

/** `DELETE /wanted/:id`: soft removal keeps fulfilled history intact. */
export async function removeWanted(
  db: Db,
  userId: string,
  wantedId: string,
  now: number,
): Promise<void> {
  const entry = await ownedEntry(db, userId, wantedId);
  await db
    .update(wantedItems)
    .set({ status: "removed", updatedAt: now })
    .where(eq(wantedItems.id, entry.id));
}

const listCursor = z.object({ t: z.number().int(), id: z.string() });

/** `GET /wanted` (idx_wanted_user_created). */
export async function listWanted(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  query: WantedListQuery,
): Promise<Page<WantedItem>> {
  const filters: SQL[] = [eq(wantedItems.userId, user.id), eq(wantedItems.status, query.status)];
  if (query.cursor) {
    const c = decodeCursor(listCursor, query.cursor);
    filters.push(sql`(${wantedItems.createdAt}, ${wantedItems.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await db
    .select({ entry: wantedItems, work: works })
    .from(wantedItems)
    .innerJoin(works, eq(works.id, wantedItems.workId))
    .where(and(...filters))
    .orderBy(desc(wantedItems.createdAt), desc(wantedItems.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const matches = await currentMatches(
    db,
    user,
    page.map((row) => row.entry),
  );
  return toPage(
    rows,
    query.limit,
    (row) => toWantedDto(config, row.entry, row.work, matches.get(row.entry.id)?.length ?? 0),
    (row) => ({ t: row.entry.createdAt, id: row.entry.id }),
  );
}

/** `GET /wanted/:id`: one owned entry, active or fulfilled; read-only like the list. */
export async function getWanted(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  wantedId: string,
): Promise<WantedItem> {
  const entry = await ownedEntry(db, user.id, wantedId);
  const work = await getWorkRow(db, entry.workId);
  if (!work) throw new AppError("NOT_FOUND");
  const matches = entry.status === "active" ? await currentMatches(db, user, [entry]) : new Map();
  return toWantedDto(config, entry, work, matches.get(entry.id)?.length ?? 0);
}

/** The member's active entry for a work (book page `myWanted`). */
export async function myWantedFor(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  work: WorkRow,
): Promise<WantedItem | null> {
  const entry = await db
    .select()
    .from(wantedItems)
    .where(
      and(
        eq(wantedItems.userId, user.id),
        eq(wantedItems.workId, work.id),
        eq(wantedItems.status, "active"),
      ),
    )
    .get();
  if (!entry) return null;
  const matches = await currentMatches(db, user, [entry]);
  return toWantedDto(config, entry, work, matches.get(entry.id)?.length ?? 0);
}

const offsetCursor = z.object({ o: z.number().int().min(0) });

/** `GET /wanted/:id/matches`, nearest first (FR-WANT-06). */
export async function wantedMatches(
  db: Db,
  config: CoversConfig,
  user: UserRow,
  wantedId: string,
  query: { limit: number; cursor?: string | undefined },
): Promise<Page<Listing>> {
  const entry = await ownedEntry(db, user.id, wantedId);
  const matches = (await currentMatches(db, user, [entry])).get(entry.id) ?? [];
  const offset = query.cursor ? decodeCursor(offsetCursor, query.cursor).o : 0;
  const slice = matches.slice(offset, offset + query.limit);
  const items = await toListings(
    db,
    config,
    slice.map((match) => match.row),
    { id: user.id, fsa: user.fsa },
  );
  const next = offset + query.limit;
  return { items, nextCursor: next < matches.length ? encodeCursor({ o: next }) : null };
}

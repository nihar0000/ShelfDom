/**
 * Listings, views and saved listings (SPEC.md FR-LIST, §4.5 "Listings near me",
 * §4.7.10). A listing is a copy that is `available` and not `private`.
 *
 * Nearby search reads candidates through the partial indexes
 * `idx_copies_listing_geo` / `idx_copies_listing_work`, newest first, then
 * removes blocked owners, attaches distances and sorts in the Worker (§4.5).
 * FSA lists go in as one JSON parameter (`json_each`) because D1 allows at most
 * 100 bound parameters per query.
 */
import { and, count, desc, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_RADIUS_KM, type RadiusKm, SAVED_MAX } from "../../../shared/constants.ts";
import { dayBucket, toIso } from "../../../shared/dates.ts";
import type { CopyCondition } from "../../../shared/enums.ts";
import { COPY_CONDITION } from "../../../shared/enums.ts";
import { areaLabel, fsaDistanceKm, fsasWithin } from "../../../shared/geo/fsa.ts";
import type {
  Listing,
  ListingDetail,
  ListingSort,
  ListingType,
  SavedListing,
} from "../../../shared/schemas/listings.ts";
import { normalizeForMatch } from "../../../shared/text.ts";
import type { Db } from "../../db/client.ts";
import {
  copies,
  copyViews,
  editions,
  offers,
  savedCopies,
  type UserRow,
  userStats,
  users,
  works,
} from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { AppError } from "../../lib/app-error.ts";
import { decodeCursor, encodeCursor, type Page } from "../../lib/pagination.ts";
import { blockedEitherWay } from "../blocks.ts";
import { toEditionDto, toWorkDto } from "../catalog/works-repo.ts";
import { toUserPublic } from "../profile.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;

/** shortcut: nearby search sorts at most this many newest candidates in the Worker; move to a geo-bucketed index when listings per area outgrow it. */
export const LISTING_SCAN_LIMIT = 300;

/** Literal predicate (not bound parameters) so SQLite can use the partial indexes. */
export const IS_LISTING = sql`${copies.availability} = 'available' AND ${copies.visibility} <> 'private'`;

/**
 * Owner is active. The unary `+` keeps SQLite from driving the query through
 * idx_users_status (every active member, then their copies); listings must be
 * read through the copies partial indexes instead (§4.5 query-plan rule).
 */
const OWNER_ACTIVE = sql`+${users.status} = 'active'`;

function selectListingRows(db: Db) {
  return db
    .select({ copy: copies, work: works, edition: editions, seller: users, stat: userStats })
    .from(copies)
    .innerJoin(works, eq(works.id, copies.workId))
    .leftJoin(editions, eq(editions.id, copies.editionId))
    .innerJoin(users, eq(users.id, copies.ownerId))
    .leftJoin(userStats, eq(userStats.userId, copies.ownerId));
}
export type ListingRow = Awaited<ReturnType<ReturnType<typeof selectListingRows>["all"]>>[number];

export interface Viewer {
  id: string | null;
  fsa: string | null;
}

/** The viewer's saves and open negotiations for a set of copies (one batch). */
async function viewerState(db: Db, viewerId: string | null, copyIds: readonly string[]) {
  if (!viewerId || copyIds.length === 0)
    return { saved: new Set<string>(), offerOf: new Map<string, string>() };
  const [saved, open] = await db.batch([
    db
      .select({ copyId: savedCopies.copyId })
      .from(savedCopies)
      .where(and(eq(savedCopies.userId, viewerId), inArray(savedCopies.copyId, [...copyIds]))),
    db
      .select({ copyId: offers.copyId, id: offers.id })
      .from(offers)
      .where(
        and(
          eq(offers.buyerId, viewerId),
          eq(offers.status, "pending"),
          inArray(offers.copyId, [...copyIds]),
        ),
      ),
  ]);
  return {
    saved: new Set(saved.map((row) => row.copyId)),
    offerOf: new Map(open.map((row) => [row.copyId, row.id])),
  };
}

function toListing(
  config: CoversConfig,
  row: ListingRow,
  viewer: Viewer,
  state: { saved: Set<string>; offerOf: Map<string, string> },
): Listing {
  const { copy, work, edition } = row;
  const distance = viewer.fsa ? fsaDistanceKm(viewer.fsa, copy.ownerFsa) : null;
  return {
    copyId: copy.id,
    work: toWorkDto(config, work),
    edition: edition ? toEditionDto(config, edition, work) : null,
    kind: copy.visibility === "for_sale" ? "for_sale" : "open_to_offers",
    priceCents: copy.visibility === "for_sale" ? copy.askingPriceCents : null,
    currency: "CAD",
    // CHECK constraint: listed copies always have a condition.
    condition: copy.condition ?? "good",
    sellerNotes: copy.sellerNotes,
    seller: toUserPublic(row.seller, row.stat ?? undefined),
    areaLabel: areaLabel(copy.ownerFsa) ?? `${copy.ownerFsa} area`,
    distanceKm: distance === null ? null : Math.round(distance * 10) / 10,
    listedAt: toIso(copy.listedAt ?? copy.createdAt),
    savedByMe: state.saved.has(copy.id),
    myOpenOfferId: state.offerOf.get(copy.id) ?? null,
  };
}

/** Map rows to listings for a viewer, loading their saves and open offers. */
export async function toListings(
  db: Db,
  config: CoversConfig,
  rows: readonly ListingRow[],
  viewer: Viewer,
): Promise<Listing[]> {
  const state = await viewerState(
    db,
    viewer.id,
    rows.map((row) => row.copy.id),
  );
  return rows.map((row) => toListing(config, row, viewer, state));
}

// ------------------------------------------------------------------- search

export interface ListingSearch {
  originFsa: string;
  radiusKm: RadiusKm;
  workId?: string | undefined;
  q?: string | undefined;
  minCondition?: CopyCondition | undefined;
  maxPriceCents?: number | undefined;
  type?: ListingType | undefined;
  sort: ListingSort;
  limit: number;
  cursor?: string | undefined;
}

const offsetCursor = z.object({ o: z.number().int().min(0).max(LISTING_SCAN_LIMIT) });

/** Conditions at least as good as `min` (COPY_CONDITION is ordered best first). */
function conditionsAtLeast(min: CopyCondition): CopyCondition[] {
  return COPY_CONDITION.slice(0, COPY_CONDITION.indexOf(min) + 1);
}

function likeTerm(value: string): string {
  return `%${value.replace(/[%_\\]/g, "\\$&")}%`;
}

/**
 * Candidate listings near an FSA, newest first (hot query, §4.5). Blocked,
 * suspended and deleted owners and the viewer's own copies are removed.
 */
export async function nearbyListingRows(
  db: Db,
  viewer: Viewer,
  search: Omit<ListingSearch, "sort" | "limit" | "cursor">,
): Promise<{ row: ListingRow; distanceKm: number }[]> {
  const within = fsasWithin(search.originFsa, search.radiusKm);
  if (within.size === 0) return [];
  const filters: SQL[] = [
    IS_LISTING,
    sql`${copies.ownerFsa} IN (SELECT value FROM json_each(${JSON.stringify([...within.keys()])}))`,
    OWNER_ACTIVE,
  ];
  if (search.workId) filters.push(eq(copies.workId, search.workId));
  if (viewer.id) filters.push(ne(copies.ownerId, viewer.id));
  if (search.q) {
    const titleTerm = likeTerm(normalizeForMatch(search.q));
    filters.push(
      sql`(${works.normTitle} LIKE ${titleTerm} ESCAPE '\\' OR ${works.authorDisplay} LIKE ${likeTerm(search.q)} ESCAPE '\\')`,
    );
  }
  if (search.minCondition)
    filters.push(inArray(copies.condition, conditionsAtLeast(search.minCondition)));
  if (search.type === "open_to_offers") filters.push(eq(copies.visibility, "open_to_offers"));
  if (search.type === "for_sale")
    filters.push(
      and(eq(copies.visibility, "for_sale"), sql`${copies.askingPriceCents} > 0`) as SQL,
    );
  if (search.type === "free")
    filters.push(and(eq(copies.visibility, "for_sale"), eq(copies.askingPriceCents, 0)) as SQL);
  if (search.maxPriceCents !== undefined)
    filters.push(
      sql`(${copies.visibility} = 'open_to_offers' OR ${copies.askingPriceCents} <= ${search.maxPriceCents})`,
    );

  const [rows, blocked] = await Promise.all([
    selectListingRows(db)
      .where(and(...filters))
      .orderBy(desc(copies.listedAt), desc(copies.id))
      .limit(LISTING_SCAN_LIMIT),
    viewer.id ? blockedEitherWay(db, viewer.id) : Promise.resolve(new Set<string>()),
  ]);
  return rows.flatMap((row) =>
    blocked.has(row.copy.ownerId)
      ? []
      : [{ row, distanceKm: within.get(row.copy.ownerFsa) ?? Number.POSITIVE_INFINITY }],
  );
}

function sortCandidates(
  candidates: { row: ListingRow; distanceKm: number }[],
  sort: ListingSort,
): void {
  const newest = (a: ListingRow, b: ListingRow) =>
    (b.copy.listedAt ?? 0) - (a.copy.listedAt ?? 0) || (a.copy.id < b.copy.id ? 1 : -1);
  if (sort === "nearest")
    candidates.sort((a, b) => a.distanceKm - b.distanceKm || newest(a.row, b.row));
  else if (sort === "price")
    // Open-to-offers listings have no price, so they follow priced ones.
    candidates.sort((a, b) => {
      const pa =
        a.row.copy.visibility === "for_sale"
          ? (a.row.copy.askingPriceCents ?? 0)
          : Number.POSITIVE_INFINITY;
      const pb =
        b.row.copy.visibility === "for_sale"
          ? (b.row.copy.askingPriceCents ?? 0)
          : Number.POSITIVE_INFINITY;
      return pa - pb || a.distanceKm - b.distanceKm || newest(a.row, b.row);
    });
}

/** `GET /listings` and `GET /books/:workId/listings` (FR-LIST-01). */
export async function searchListings(
  db: Db,
  config: CoversConfig,
  viewer: Viewer,
  search: ListingSearch,
): Promise<Page<Listing>> {
  const candidates = await nearbyListingRows(db, viewer, search);
  sortCandidates(candidates, search.sort);
  const offset = search.cursor ? decodeCursor(offsetCursor, search.cursor).o : 0;
  const slice = candidates.slice(offset, offset + search.limit);
  const next = offset + search.limit;
  const items = await toListings(
    db,
    config,
    slice.map((c) => c.row),
    { id: viewer.id, fsa: search.originFsa },
  );
  return {
    items,
    nextCursor:
      next < candidates.length && next <= LISTING_SCAN_LIMIT ? encodeCursor({ o: next }) : null,
  };
}

/** Resolve the search origin: a member's own FSA, else the visitor's `fsa`. */
export function searchOrigin(
  member: UserRow | null,
  fsa: string | undefined,
  radiusKm: RadiusKm | undefined,
): { originFsa: string; radiusKm: RadiusKm } {
  const originFsa = member?.fsa ?? fsa;
  if (!originFsa) throw new AppError("LOCATION_REQUIRED");
  const fallback = (member?.defaultRadiusKm ?? DEFAULT_RADIUS_KM) as RadiusKm;
  return { originFsa, radiusKm: radiusKm ?? fallback };
}

/** Current listings of some works by active owners (idx_copies_listing_work). */
export async function listingRowsForWorks(
  db: Db,
  workIds: readonly string[],
): Promise<ListingRow[]> {
  if (workIds.length === 0) return [];
  return selectListingRows(db)
    .where(and(inArray(copies.workId, [...workIds]), IS_LISTING, OWNER_ACTIVE))
    .limit(LISTING_SCAN_LIMIT);
}

// ------------------------------------------------------------------- detail

/** A seller's listings, newest first (listing detail, public profile). */
export function sellerListingRows(db: Db, ownerId: string, limit: number, exceptCopyId?: string) {
  return selectListingRows(db)
    .where(
      and(
        eq(copies.ownerId, ownerId),
        exceptCopyId ? ne(copies.id, exceptCopyId) : undefined,
        IS_LISTING,
      ),
    )
    .orderBy(desc(copies.listedAt))
    .limit(limit);
}

/**
 * `GET /listings/:copyId` (FR-LIST-04/05/06). A copy that was listed but no
 * longer is returns `410 LISTING_GONE`; hidden or unknown copies `404`.
 */
export async function getListing(
  db: Db,
  config: CoversConfig,
  viewer: Viewer,
  copyId: string,
  now: number,
): Promise<ListingDetail> {
  const row = await selectListingRows(db).where(eq(copies.id, copyId)).get();
  if (row?.seller.status !== "active") throw new AppError("LISTING_NOT_FOUND");
  if (viewer.id && viewer.id !== row.copy.ownerId) {
    const blocked = await blockedEitherWay(db, viewer.id);
    if (blocked.has(row.copy.ownerId)) throw new AppError("LISTING_NOT_FOUND");
  }
  const isListing = row.copy.availability === "available" && row.copy.visibility !== "private";
  if (!isListing) {
    if (row.copy.listedAt === null) throw new AppError("LISTING_NOT_FOUND");
    throw new AppError("LISTING_GONE");
  }

  const others = await sellerListingRows(db, row.copy.ownerId, 6, row.copy.id);
  // FR-LIST-05: one unique view per signed-in non-owner per copy per UTC day.
  if (viewer.id && viewer.id !== row.copy.ownerId) {
    await db
      .insert(copyViews)
      .values({ copyId: row.copy.id, viewerId: viewer.id, day: dayBucket(now) })
      .onConflictDoNothing();
  }
  const [listing, ...otherListings] = await toListings(db, config, [row, ...others], viewer);
  if (!listing) throw new AppError("LISTING_NOT_FOUND");
  return { ...listing, otherListings };
}

// ------------------------------------------------------------------- saved

/** `PUT /listings/:copyId/save` (FR-LIST-08). */
export async function saveListing(
  db: Db,
  userId: string,
  copyId: string,
  now: number,
): Promise<void> {
  const [listing, existing, total] = await db.batch([
    db
      .select({ ownerId: copies.ownerId })
      .from(copies)
      .innerJoin(users, eq(users.id, copies.ownerId))
      .where(and(eq(copies.id, copyId), IS_LISTING, eq(users.status, "active"))),
    db
      .select({ copyId: savedCopies.copyId })
      .from(savedCopies)
      .where(and(eq(savedCopies.userId, userId), eq(savedCopies.copyId, copyId))),
    db.select({ n: count() }).from(savedCopies).where(eq(savedCopies.userId, userId)),
  ]);
  const owner = listing[0]?.ownerId;
  if (!owner || owner === userId) throw new AppError("LISTING_NOT_FOUND");
  if ((await blockedEitherWay(db, userId)).has(owner)) throw new AppError("LISTING_NOT_FOUND");
  if (existing.length > 0) return;
  if ((total[0]?.n ?? 0) >= SAVED_MAX) throw new AppError("SAVED_LIMIT");
  await db.insert(savedCopies).values({ userId, copyId, createdAt: now }).onConflictDoNothing();
}

export async function unsaveListing(db: Db, userId: string, copyId: string): Promise<void> {
  await db
    .delete(savedCopies)
    .where(and(eq(savedCopies.userId, userId), eq(savedCopies.copyId, copyId)));
}

const savedCursor = z.object({ t: z.number().int(), id: z.string() });

/** `GET /saved`: newest saves first, including listings that are no longer available. */
export async function listSaved(
  db: Db,
  config: CoversConfig,
  viewer: Viewer & { id: string },
  query: { limit: number; cursor?: string | undefined },
): Promise<Page<SavedListing>> {
  const filters: SQL[] = [eq(savedCopies.userId, viewer.id)];
  if (query.cursor) {
    const c = decodeCursor(savedCursor, query.cursor);
    filters.push(
      sql`(${savedCopies.createdAt} < ${c.t} OR (${savedCopies.createdAt} = ${c.t} AND ${savedCopies.copyId} < ${c.id}))`,
    );
  }
  const [rows, blocked] = await Promise.all([
    db
      .select({
        saved: savedCopies,
        copy: copies,
        work: works,
        edition: editions,
        seller: users,
        stat: userStats,
      })
      .from(savedCopies)
      .innerJoin(copies, eq(copies.id, savedCopies.copyId))
      .innerJoin(works, eq(works.id, copies.workId))
      .leftJoin(editions, eq(editions.id, copies.editionId))
      .innerJoin(users, eq(users.id, copies.ownerId))
      .leftJoin(userStats, eq(userStats.userId, copies.ownerId))
      .where(and(...filters))
      .orderBy(desc(savedCopies.createdAt), desc(savedCopies.copyId))
      .limit(query.limit + 1),
    blockedEitherWay(db, viewer.id),
  ]);
  const hasMore = rows.length > query.limit;
  const page = rows.slice(0, query.limit);
  const visible = page.filter(
    (row) => !blocked.has(row.copy.ownerId) && row.seller.status !== "deleted",
  );
  const listings = await toListings(db, config, visible, viewer);
  const last = page.at(-1);
  return {
    items: listings.map((listing, index) => {
      const row = visible[index];
      const stillAvailable =
        row !== undefined &&
        row.copy.availability === "available" &&
        row.copy.visibility !== "private" &&
        row.seller.status === "active";
      return { ...listing, stillAvailable };
    }),
    nextCursor:
      hasMore && last ? encodeCursor({ t: last.saved.createdAt, id: last.saved.copyId }) : null,
  };
}

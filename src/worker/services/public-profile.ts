/**
 * Public profiles (SPEC.md §4.7.5, FR-PROF-01 to 04, R-6).
 */
import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Work } from "../../shared/schemas/books.ts";
import type { PublicProfile } from "../../shared/schemas/safety.ts";
import type { Review } from "../../shared/schemas/trades.ts";
import type { Db } from "../db/client.ts";
import { blocks, copies, type UserRow, userStats, users, works } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, encodeCursor, type Page } from "../lib/pagination.ts";
import { toWorkDto } from "./catalog/works-repo.ts";
import { sellerListingRows, toListings } from "./marketplace/listings.ts";
import { listReviewsReceived } from "./marketplace/trades.ts";
import { toUserPublic } from "./profile.ts";

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;

const PROFILE_LISTINGS = 12;
const SHELF_PREVIEW = 24;
const PROFILE_REVIEWS = 5;

/**
 * The profile owner if `viewer` may see it (FR-PROF-02, R-6): owners always;
 * otherwise the member must be active, not hidden, visible to visitors only if
 * public, and must not have blocked the viewer.
 */
async function visibleOwner(
  db: Db,
  handle: string,
  viewer: UserRow | null,
): Promise<{ owner: UserRow; blockedByMe: boolean }> {
  const owner = await db.select().from(users).where(eq(users.handle, handle)).get();
  if (!owner) throw new AppError("NOT_FOUND");
  if (viewer?.id === owner.id) return { owner, blockedByMe: false };
  if (owner.status !== "active" || owner.profileVisibility === "hidden")
    throw new AppError("NOT_FOUND");
  const member = viewer?.status === "active" ? viewer : null;
  if (owner.profileVisibility === "members" && !member) throw new AppError("NOT_FOUND");
  if (!member) return { owner, blockedByMe: false };
  const rows = await db
    .select({ blockerId: blocks.blockerId })
    .from(blocks)
    .where(
      sql`(${blocks.blockerId} = ${owner.id} AND ${blocks.blockedId} = ${member.id}) OR (${blocks.blockerId} = ${member.id} AND ${blocks.blockedId} = ${owner.id})`,
    );
  if (rows.some((row) => row.blockerId === owner.id)) throw new AppError("NOT_FOUND");
  return { owner, blockedByMe: rows.length > 0 };
}

/** FR-PROF-01, FR-PROF-04: owned copies not hidden from the profile, one entry per work. */
function shelfWorks(db: Db, ownerId: string) {
  return db
    .select({ work: works, latest: sql<number>`max(${copies.createdAt})`.as("latest") })
    .from(copies)
    .innerJoin(works, eq(works.id, copies.workId))
    .where(
      and(
        eq(copies.ownerId, ownerId),
        notInArray(copies.availability, ["removed", "sold", "traded"]),
        eq(copies.hiddenFromProfile, false),
      ),
    )
    .groupBy(works.id)
    .orderBy(desc(sql`latest`), desc(works.id));
}

/** `GET /users/:handle`. */
export async function getPublicProfile(
  db: Db,
  config: CoversConfig,
  handle: string,
  viewer: UserRow | null,
  now: number,
): Promise<PublicProfile> {
  const { owner, blockedByMe } = await visibleOwner(db, handle, viewer);
  const [stat, listingRows, shelf, reviews] = await Promise.all([
    db.select().from(userStats).where(eq(userStats.userId, owner.id)).get(),
    sellerListingRows(db, owner.id, PROFILE_LISTINGS),
    owner.shelfPublic ? shelfWorks(db, owner.id).limit(SHELF_PREVIEW) : Promise.resolve([]),
    listReviewsReceived(db, owner.id, { limit: PROFILE_REVIEWS }, viewer?.id ?? null, now),
  ]);
  const listings = await toListings(db, config, listingRows, {
    id: viewer?.id ?? null,
    fsa: viewer?.fsa ?? null,
  });
  return {
    user: toUserPublic(owner, stat),
    bio: owner.bio,
    listings,
    shelfPreview: shelf.map((row) => toWorkDto(config, row.work)),
    reviews: reviews.items,
    isBlockedByMe: viewer?.status === "active" && viewer.id !== owner.id ? blockedByMe : null,
  };
}

const shelfCursor = z.object({ o: z.number().int().min(0) });

/** `GET /users/:handle/shelf`: 404 unless the shelf is public (or it's mine). */
export async function getPublicShelf(
  db: Db,
  config: CoversConfig,
  handle: string,
  viewer: UserRow | null,
  query: { limit: number; cursor?: string | undefined },
): Promise<Page<Work>> {
  const { owner } = await visibleOwner(db, handle, viewer);
  if (!owner.shelfPublic && viewer?.id !== owner.id) throw new AppError("NOT_FOUND");
  // shortcut: offset paging (one GROUP BY row per work); fine for personal shelves, switch to keyset past ~10k works.
  const offset = query.cursor ? decodeCursor(shelfCursor, query.cursor).o : 0;
  const rows = await shelfWorks(db, owner.id)
    .limit(query.limit + 1)
    .offset(offset);
  const hasMore = rows.length > query.limit;
  return {
    items: rows.slice(0, query.limit).map((row) => toWorkDto(config, row.work)),
    nextCursor: hasMore ? encodeCursor({ o: offset + query.limit }) : null,
  };
}

/** `GET /users/:handle/reviews`. */
export async function getPublicReviews(
  db: Db,
  handle: string,
  viewer: UserRow | null,
  query: { limit: number; cursor?: string | undefined },
  now: number,
): Promise<Page<Review>> {
  const { owner } = await visibleOwner(db, handle, viewer);
  return listReviewsReceived(db, owner.id, query, viewer?.id ?? null, now);
}

/**
 * Wanted matching (SPEC.md FR-WANT-04, FR-WANT-05, §4.8 `wanted.match`).
 * Each (entry, copy) pair is recorded once in `wanted_notifications`:
 * `notified = 1` when it sent a notification, `0` when the member already saw
 * the match in a response (entry created or widened).
 */
import { and, eq, ne } from "drizzle-orm";
import { fsaDistanceKm } from "../../../shared/geo/fsa.ts";
import type { Db } from "../../db/client.ts";
import { copies, users, wantedItems, wantedNotifications } from "../../db/schema.ts";
import type { JobMessage } from "../../jobs/messages.ts";
import { blockedEitherWay } from "../blocks.ts";
import { type NewNotification, notificationStatements, queueJobs } from "../notifications.ts";

/** §4.8: at most 100 entries are notified per job; the rest go to a follow-up job. */
export const WANTED_MATCH_BATCH = 100;

export interface MatchCopy {
  ownerId: string;
  ownerFsa: string;
  visibility: "private" | "open_to_offers" | "for_sale";
  askingPriceCents: number | null;
}

export interface MatchEntry {
  userId: string;
  userFsa: string | null;
  radiusKm: number;
  maxPriceCents: number | null;
}

/**
 * FR-WANT-04 (same work and listing status are checked by the caller's query).
 * Returns the distance in km when the copy matches, otherwise null.
 */
export function matchDistance(
  copy: MatchCopy,
  entry: MatchEntry,
  blocked: ReadonlySet<string>,
): number | null {
  if (copy.visibility === "private" || copy.ownerId === entry.userId) return null;
  if (blocked.has(entry.userId) || !entry.userFsa) return null;
  const distance = fsaDistanceKm(copy.ownerFsa, entry.userFsa);
  if (distance === null || distance > entry.radiusKm) return null;
  const priceOk =
    copy.visibility === "open_to_offers" ||
    entry.maxPriceCents === null ||
    (copy.askingPriceCents !== null && copy.askingPriceCents <= entry.maxPriceCents);
  return priceOk ? distance : null;
}

/**
 * `wanted.match` job: notify every new matching entry for a copy that just
 * became a listing or dropped its price.
 */
export async function runWantedMatch(
  db: Db,
  jobs: Queue<JobMessage>,
  copyId: string,
  now: number,
): Promise<{ notified: number; more: boolean }> {
  const copy = await db
    .select({
      id: copies.id,
      workId: copies.workId,
      ownerId: copies.ownerId,
      ownerFsa: copies.ownerFsa,
      visibility: copies.visibility,
      availability: copies.availability,
      askingPriceCents: copies.askingPriceCents,
      ownerStatus: users.status,
    })
    .from(copies)
    .innerJoin(users, eq(users.id, copies.ownerId))
    .where(eq(copies.id, copyId))
    .get();
  if (
    copy?.availability !== "available" ||
    copy.visibility === "private" ||
    copy.ownerStatus !== "active"
  ) {
    return { notified: 0, more: false };
  }

  const [entries, seen, blocked] = await Promise.all([
    db
      .select({
        id: wantedItems.id,
        userId: wantedItems.userId,
        radiusKm: wantedItems.radiusKm,
        maxPriceCents: wantedItems.maxPriceCents,
        alertMode: wantedItems.alertMode,
        userFsa: users.fsa,
      })
      .from(wantedItems)
      .innerJoin(users, eq(users.id, wantedItems.userId))
      .where(
        and(
          eq(wantedItems.workId, copy.workId),
          eq(wantedItems.status, "active"),
          eq(users.status, "active"),
          ne(wantedItems.userId, copy.ownerId),
        ),
      ),
    db
      .select({ wantedId: wantedNotifications.wantedId })
      .from(wantedNotifications)
      .where(eq(wantedNotifications.copyId, copy.id)),
    blockedEitherWay(db, copy.ownerId),
  ]);
  const already = new Set(seen.map((row) => row.wantedId));
  const fresh = entries.flatMap((entry) => {
    if (already.has(entry.id)) return [];
    const distance = matchDistance(copy, entry, blocked);
    return distance === null ? [] : [{ entry, distance }];
  });
  const batch = fresh.slice(0, WANTED_MATCH_BATCH);
  if (batch.length === 0) return { notified: 0, more: false };

  const items: NewNotification[] = batch.map(({ entry, distance }) => ({
    userId: entry.userId,
    type: "wanted_match",
    data: {
      workId: copy.workId,
      copyId: copy.id,
      amountCents: copy.visibility === "for_sale" ? copy.askingPriceCents : null,
      distanceKm: Math.round(distance * 10) / 10,
    },
    push: entry.alertMode === "instant",
  }));
  const { statements, pushes } = notificationStatements(db, items, now);
  const records = batch.map(({ entry }) =>
    db
      .insert(wantedNotifications)
      .values({ wantedId: entry.id, copyId: copy.id, notified: true, createdAt: now })
      .onConflictDoNothing(),
  );
  const [first, ...rest] = [...records, ...statements];
  if (first) await db.batch([first, ...rest]);
  const more = fresh.length > batch.length;
  await queueJobs(jobs, [
    ...pushes,
    ...(more ? [{ type: "wanted.match", v: 1, copyId: copy.id } as const] : []),
  ]);
  return { notified: batch.length, more };
}

/**
 * Record current matches as already seen (`notified = 0`) for entries that
 * were just created or widened (FR-WANT-05), so they never notify later.
 */
export async function recordSeenMatches(
  db: Db,
  pairs: readonly { wantedId: string; copyId: string }[],
  now: number,
): Promise<void> {
  if (pairs.length === 0) return;
  const [first, ...rest] = pairs.map((pair) =>
    db
      .insert(wantedNotifications)
      .values({ ...pair, notified: false, createdAt: now })
      .onConflictDoNothing(),
  );
  if (first) await db.batch([first, ...rest]);
}

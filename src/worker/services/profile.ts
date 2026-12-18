/**
 * The current account (SPEC.md §2.3.2, §4.7.1 `Me`, §4.7.4): DTO mapping,
 * onboarding, profile edits, handle availability and the Quebec waitlist.
 * Only the FSA of a postal code is ever stored (FR-ONB-02).
 */
import { and, count, eq, gt, inArray, or, sql } from "drizzle-orm";
import {
  HANDLE_CHANGE_COOLDOWN_DAYS,
  RADIUS_OPTIONS_KM,
  type RadiusKm,
  WANTED_MAX_ACTIVE,
} from "../../shared/constants.ts";
import { DAY_MS, dayBucket, toIso } from "../../shared/dates.ts";
import { areaLabel, isQuebecFsa, lookupFsa, toFsa } from "../../shared/geo/fsa.ts";
import { newId } from "../../shared/ids.ts";
import {
  FORMER_MEMBER,
  HANDLE_PATTERN,
  handleCandidates,
  isReservedHandle,
  type Me,
  type UserOrFormer,
  type UserPublic,
} from "../../shared/schemas/me.ts";
import type { Db } from "../db/client.ts";
import {
  copies,
  handleReservations,
  scans,
  type UserRow,
  userStats,
  users,
  waitlistEntries,
  wantedItems,
} from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import { AppError } from "../lib/app-error.ts";

const HANDLE_COOLDOWN_MS = HANDLE_CHANGE_COOLDOWN_DAYS * DAY_MS;
/** Released handles stay reserved for 30 days (FR-PROF-06). */
const HANDLE_RESERVATION_MS = 30 * DAY_MS;
const SUGGESTION_COUNT = 3;

function asRadius(value: number): RadiusKm {
  return (RADIUS_OPTIONS_KM as readonly number[]).includes(value) ? (value as RadiusKm) : 25;
}

type StatRow = typeof userStats.$inferSelect;

/** Map a user row and its stats to the §4.7.1 `UserPublic` shape. */
export function toUserPublic(user: UserRow, stat: StatRow | undefined): UserPublic {
  const usePhoto = user.useGooglePhoto && user.googlePhotoUrl !== null;
  return {
    id: user.id,
    handle: user.handle ?? "",
    displayName: user.displayName ?? "",
    areaLabel: user.fsa ? areaLabel(user.fsa) : null,
    memberSince: toIso(user.createdAt),
    avatar: {
      kind: usePhoto ? "photo" : "crest",
      crestSeed: user.crestSeed,
      photoUrl: usePhoto ? user.googlePhotoUrl : null,
    },
    rating: { average: stat?.ratingAvg ?? null, count: stat?.ratingCount ?? 0 },
    tradesCompleted: stat?.tradesCompleted ?? 0,
    crestTier: stat?.crestTier ?? null,
  };
}

/**
 * Load `UserPublic` for many IDs in one batch. Deleted members and IDs that no
 * longer exist map to `FormerMember` (§6.11).
 */
export async function loadUsersPublic(
  db: Db,
  ids: readonly (string | null)[],
): Promise<(id: string | null) => UserOrFormer> {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  const byId = new Map<string, UserPublic>();
  if (unique.length > 0) {
    const rows = await db
      .select({ user: users, stat: userStats })
      .from(users)
      .leftJoin(userStats, eq(userStats.userId, users.id))
      .where(inArray(users.id, unique));
    for (const row of rows) {
      if (row.user.status !== "deleted" && row.user.handle)
        byId.set(row.user.id, toUserPublic(row.user, row.stat ?? undefined));
    }
  }
  return (id) => (id === null ? FORMER_MEMBER : (byId.get(id) ?? FORMER_MEMBER));
}

/** Map a user row (plus stats and usage) to the §4.7.1 `Me` shape. */
export async function toMe(db: Db, config: AppConfig, user: UserRow, now: number): Promise<Me> {
  const dayStart = dayBucket(now) * DAY_MS;
  const [stats, scansToday, wanted] = await db.batch([
    db.select().from(userStats).where(eq(userStats.userId, user.id)),
    db
      .select({ n: count() })
      .from(scans)
      .where(
        and(
          eq(scans.ownerId, user.id),
          eq(scans.countsTowardQuota, true),
          sql`${scans.createdAt} >= ${dayStart}`,
        ),
      ),
    db
      .select({ n: count() })
      .from(wantedItems)
      .where(and(eq(wantedItems.userId, user.id), eq(wantedItems.status, "active"))),
  ]);
  const handleChangeAt =
    user.handleChangedAt === null ? null : user.handleChangedAt + HANDLE_COOLDOWN_MS;
  return {
    ...toUserPublic(user, stats[0]),
    email: user.email,
    status: user.status === "deleted" ? "suspended" : user.status,
    role: user.role,
    fsa: user.fsa,
    defaultRadiusKm: asRadius(user.defaultRadiusKm),
    profileVisibility: user.profileVisibility,
    shelfPublic: user.shelfPublic,
    bio: user.bio,
    plan: user.plan,
    useGooglePhoto: user.useGooglePhoto,
    notifyPrefs: user.notifyPrefs,
    marketingOptIn: user.marketingOptIn,
    scanNoticeAcknowledged: user.scanNoticeAckAt !== null,
    limits: {
      scansPerDay: config.SCAN_DAILY_LIMIT_PER_USER,
      scansUsedToday: scansToday[0]?.n ?? 0,
      wantedMax: WANTED_MAX_ACTIVE,
      wantedActive: wanted[0]?.n ?? 0,
    },
    handleChangeAvailableAt:
      handleChangeAt !== null && handleChangeAt > now ? toIso(handleChangeAt) : null,
    createdAt: toIso(user.createdAt),
  };
}

// Handles

/** The subset of `handles` that are free for `userId` right now. */
async function availableHandles(
  db: Db,
  handles: readonly string[],
  userId: string,
  now: number,
): Promise<Set<string>> {
  if (handles.length === 0) return new Set();
  const [taken, reserved] = await db.batch([
    db
      .select({ handle: users.handle })
      .from(users)
      .where(and(inArray(users.handle, [...handles]), sql`${users.id} <> ${userId}`)),
    db
      .select({ handle: handleReservations.handle })
      .from(handleReservations)
      .where(
        and(
          inArray(handleReservations.handle, [...handles]),
          gt(handleReservations.expiresAt, now),
          or(
            sql`${handleReservations.releasedBy} IS NULL`,
            sql`${handleReservations.releasedBy} <> ${userId}`,
          ),
        ),
      ),
  ]);
  const blocked = new Set([...taken, ...reserved].map((row) => row.handle));
  return new Set(handles.filter((handle) => !blocked.has(handle)));
}

/** Up to three available suggestions derived from `input` (FR-ONB-06, E-1.7). */
export async function suggestHandles(
  db: Db,
  input: string,
  userId: string,
  now: number,
): Promise<string[]> {
  const candidates = handleCandidates(input).filter((handle) => handle !== input);
  const free = await availableHandles(db, candidates, userId, now);
  return candidates.filter((handle) => free.has(handle)).slice(0, SUGGESTION_COUNT);
}

export async function checkHandle(
  db: Db,
  handle: string,
  userId: string,
  now: number,
): Promise<{ available: boolean; suggestions: string[] }> {
  const normalized = handle.trim().toLowerCase();
  const valid = HANDLE_PATTERN.test(normalized) && !isReservedHandle(normalized);
  const available =
    valid && (await availableHandles(db, [normalized], userId, now)).has(normalized);
  // Suggestions always come back, so the form can offer them from the display name (FR-ONB-06).
  const suggestions = await suggestHandles(db, normalized || "reader", userId, now);
  return {
    available,
    suggestions: suggestions.filter((handle) => handle !== normalized).slice(0, 3),
  };
}

async function assertHandleFree(
  db: Db,
  handle: string,
  userId: string,
  now: number,
): Promise<void> {
  if (
    isReservedHandle(handle) ||
    !(await availableHandles(db, [handle], userId, now)).has(handle)
  ) {
    throw new AppError("HANDLE_TAKEN", undefined, {
      suggestions: await suggestHandles(db, handle, userId, now),
    });
  }
}

function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : "";
  return message.includes("UNIQUE constraint failed");
}

// Postal codes

/**
 * Validate a postal code down to an existing FSA (FR-ONB-03) and apply the
 * Quebec rule (FR-ONB-04). Returns the FSA only.
 */
export function resolveFsa(config: AppConfig, postalCode: string): string {
  const fsa = toFsa(postalCode);
  if (!fsa || !lookupFsa(fsa)) throw new AppError("POSTAL_CODE_INVALID");
  if (!config.QUEBEC_SIGNUPS_ENABLED && isQuebecFsa(fsa))
    throw new AppError("REGION_NOT_AVAILABLE");
  return fsa;
}

// Onboarding (FR-ONB-01 to 06)

export interface OnboardingInput {
  displayName: string;
  handle: string;
  postalCode: string;
  termsVersion: string;
  privacyVersion: string;
  marketingOptIn: boolean;
}

export async function completeOnboarding(
  db: Db,
  config: AppConfig,
  user: UserRow,
  input: OnboardingInput,
  now: number,
): Promise<UserRow> {
  if (user.status !== "pending_onboarding") throw new AppError("FORBIDDEN");
  if (
    input.termsVersion !== config.LEGAL_TERMS_VERSION ||
    input.privacyVersion !== config.LEGAL_PRIVACY_VERSION
  ) {
    throw new AppError("TERMS_VERSION_STALE");
  }
  const fsa = resolveFsa(config, input.postalCode);
  await assertHandleFree(db, input.handle, user.id, now);
  try {
    const updated = await db
      .update(users)
      .set({
        displayName: input.displayName,
        handle: input.handle,
        fsa,
        status: "active",
        ageAttestedAt: now,
        termsVersion: input.termsVersion,
        privacyVersion: input.privacyVersion,
        termsAcceptedAt: now,
        marketingOptIn: input.marketingOptIn,
        marketingOptInAt: input.marketingOptIn ? now : null,
        updatedAt: now,
      })
      .where(and(eq(users.id, user.id), eq(users.status, "pending_onboarding")))
      .returning()
      .get();
    if (!updated) throw new AppError("FORBIDDEN");
    await db.delete(handleReservations).where(eq(handleReservations.handle, input.handle));
    return updated;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("HANDLE_TAKEN", undefined, {
        suggestions: await suggestHandles(db, input.handle, user.id, now),
      });
    }
    throw error;
  }
}

/** Quebec waitlist (E-1.6): the account stays pending. */
export async function joinWaitlist(
  db: Db,
  user: UserRow,
  postalCode: string,
  now: number,
): Promise<void> {
  const fsa = toFsa(postalCode);
  if (!fsa || !lookupFsa(fsa)) {
    throw new AppError("VALIDATION_FAILED", undefined, [
      { path: "postalCode", message: "Enter a valid Canadian postal code, like M1B 2K3." },
    ]);
  }
  await db
    .insert(waitlistEntries)
    .values({ id: newId("wtl", now), email: user.email, fsa, consentAt: now, createdAt: now })
    .onConflictDoUpdate({ target: waitlistEntries.email, set: { fsa, consentAt: now } });
}

// Profile edits (PATCH /me)

export interface PatchMeInput {
  displayName?: string;
  bio?: string | null;
  handle?: string;
  postalCode?: string;
  defaultRadiusKm?: RadiusKm;
  profileVisibility?: UserRow["profileVisibility"];
  shelfPublic?: boolean;
  useGooglePhoto?: boolean;
  crestSeed?: number;
  notifyPrefs?: UserRow["notifyPrefs"];
  marketingOptIn?: boolean;
}

export async function updateMe(
  db: Db,
  config: AppConfig,
  user: UserRow,
  input: PatchMeInput,
  now: number,
): Promise<UserRow> {
  const set: Partial<typeof users.$inferInsert> = { updatedAt: now };
  if (input.displayName !== undefined) set.displayName = input.displayName;
  if (input.bio !== undefined) set.bio = input.bio === "" ? null : input.bio;
  if (input.defaultRadiusKm !== undefined) set.defaultRadiusKm = input.defaultRadiusKm;
  if (input.profileVisibility !== undefined) set.profileVisibility = input.profileVisibility;
  if (input.shelfPublic !== undefined) set.shelfPublic = input.shelfPublic;
  if (input.useGooglePhoto !== undefined) set.useGooglePhoto = input.useGooglePhoto;
  if (input.crestSeed !== undefined) set.crestSeed = input.crestSeed;
  if (input.notifyPrefs !== undefined) set.notifyPrefs = input.notifyPrefs;
  if (input.marketingOptIn !== undefined && input.marketingOptIn !== user.marketingOptIn) {
    set.marketingOptIn = input.marketingOptIn;
    set.marketingOptInAt = input.marketingOptIn ? now : null;
  }

  const handleChanged = input.handle !== undefined && input.handle !== user.handle;
  if (handleChanged && input.handle !== undefined) {
    if (user.handleChangedAt !== null && user.handleChangedAt + HANDLE_COOLDOWN_MS > now) {
      throw new AppError("HANDLE_COOLDOWN", undefined, {
        date: toIso(user.handleChangedAt + HANDLE_COOLDOWN_MS),
      });
    }
    await assertHandleFree(db, input.handle, user.id, now);
    set.handle = input.handle;
    set.handleChangedAt = now;
  }

  let fsa: string | null = null;
  if (input.postalCode !== undefined) {
    fsa = resolveFsa(config, input.postalCode);
    set.fsa = fsa;
  }

  const update = db.update(users).set(set).where(eq(users.id, user.id)).returning();
  const extra = [
    ...(handleChanged && user.handle
      ? [
          db
            .insert(handleReservations)
            .values({
              handle: user.handle,
              releasedBy: user.id,
              expiresAt: now + HANDLE_RESERVATION_MS,
            })
            .onConflictDoUpdate({
              target: handleReservations.handle,
              set: { releasedBy: user.id, expiresAt: now + HANDLE_RESERVATION_MS },
            }),
        ]
      : []),
    ...(handleChanged && input.handle
      ? [db.delete(handleReservations).where(eq(handleReservations.handle, input.handle))]
      : []),
    // §4.7.4: a postal-code change moves every owned copy in the same batch.
    ...(fsa && fsa !== user.fsa
      ? [
          db
            .update(copies)
            .set({ ownerFsa: fsa, updatedAt: now })
            .where(eq(copies.ownerId, user.id)),
        ]
      : []),
  ];
  try {
    const [rows] = await db.batch([update, ...extra]);
    const updated = rows[0];
    if (!updated) throw new AppError("NOT_FOUND");
    return updated;
  } catch (error) {
    if (isUniqueViolation(error) && input.handle) {
      throw new AppError("HANDLE_TAKEN", undefined, {
        suggestions: await suggestHandles(db, input.handle, user.id, now),
      });
    }
    throw error;
  }
}

export async function acknowledgeScanNotice(db: Db, userId: string, now: number): Promise<void> {
  await db.update(users).set({ scanNoticeAckAt: now, updatedAt: now }).where(eq(users.id, userId));
}

/**
 * Accounts keyed by lowercase, verified email (FR-AUTH-08, FR-AUTH-09).
 * Google and email sign-in resolve to the same account; addresses listed in
 * `ADMIN_EMAILS` get `role = 'admin'` at sign-in.
 */
import { and, eq } from "drizzle-orm";
import { newId } from "../../../shared/ids.ts";
import type { Db } from "../../db/client.ts";
import { oauthAccounts, type UserRow, users } from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { randomBytes } from "../../lib/crypto.ts";

/** A random 32-bit seed for the generated crest (FR-PROF-05). */
export function randomCrestSeed(): number {
  const [a = 0, b = 0, c = 0, d = 0] = randomBytes(4);
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

/**
 * Find the account for a verified email, creating a pending one on first
 * sign-in, and apply the admin bootstrap.
 */
export async function findOrCreateUser(
  db: Db,
  config: AppConfig,
  email: string,
  now: number,
): Promise<UserRow> {
  const normalized = email.trim().toLowerCase();
  const isAdmin = config.ADMIN_EMAILS.includes(normalized);
  const existing = await db.select().from(users).where(eq(users.email, normalized)).get();
  if (existing) {
    if (isAdmin && existing.role !== "admin") {
      const updated = await db
        .update(users)
        .set({ role: "admin", updatedAt: now })
        .where(eq(users.id, existing.id))
        .returning()
        .get();
      return updated ?? existing;
    }
    return existing;
  }
  const created = await db
    .insert(users)
    .values({
      id: newId("usr", now),
      email: normalized,
      emailVerifiedAt: now,
      role: isAdmin ? "admin" : "member",
      crestSeed: randomCrestSeed(),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: users.email })
    .returning()
    .get();
  if (created) return created;
  // A concurrent first sign-in created it a moment ago.
  const raced = await db.select().from(users).where(eq(users.email, normalized)).get();
  if (!raced) throw new Error("User insert conflicted but no row exists");
  return raced;
}

/** Where a freshly signed-in user goes (§2.1 redirect rules). */
export function postSignInPath(user: UserRow, requested: string | null): string {
  if (user.status === "pending_onboarding") return "/onboarding";
  return requested ?? "/home";
}

/**
 * Resolve a Google identity to an account (FR-AUTH-02, FR-AUTH-08): by linked
 * Google subject first, else by verified email, then link the subject and keep
 * the profile photo URL current (shown only if the member opts in).
 */
export async function signInWithGoogle(
  db: Db,
  config: AppConfig,
  identity: { sub: string; email: string; picture: string | null },
  now: number,
): Promise<UserRow> {
  const linked = await db
    .select({ user: users })
    .from(oauthAccounts)
    .innerJoin(users, eq(users.id, oauthAccounts.userId))
    .where(
      and(eq(oauthAccounts.provider, "google"), eq(oauthAccounts.providerUserId, identity.sub)),
    )
    .get();
  const user = linked?.user ?? (await findOrCreateUser(db, config, identity.email, now));
  const [, updated] = await db.batch([
    db
      .insert(oauthAccounts)
      .values({ provider: "google", providerUserId: identity.sub, userId: user.id, createdAt: now })
      .onConflictDoNothing(),
    db
      .update(users)
      .set({ googlePhotoUrl: identity.picture, updatedAt: now })
      .where(eq(users.id, user.id))
      .returning(),
  ]);
  return updated[0] ?? user;
}

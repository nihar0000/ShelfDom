/** Seeding helpers for marketplace integration tests (SPEC.md §8.1). */
import { newId } from "../../src/shared/ids.ts";
import {
  blocks,
  type copies,
  copies as copiesTable,
  type UserRow,
} from "../../src/worker/db/schema.ts";
import type { Bindings } from "../../src/worker/env.ts";
import { capturingQueue } from "./catalog-fakes.ts";
import { type CallOptions, db, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";

type CopyInsert = typeof copies.$inferInsert;

/** A copy owned by `owner`; listed `for_sale` at $10 in good condition by default. */
export async function seedCopy(
  owner: { id: string; fsa: string | null },
  workId: string,
  overrides: Partial<CopyInsert> = {},
) {
  const visibility = overrides.visibility ?? "for_sale";
  const row = await db
    .insert(copiesTable)
    .values({
      id: newId("cpy", T0),
      ownerId: owner.id,
      workId,
      ownerFsa: owner.fsa ?? "M5V",
      visibility,
      condition: visibility === "private" ? null : "good",
      askingPriceCents: visibility === "for_sale" ? 1000 : null,
      addedVia: "search",
      listedAt: visibility === "private" ? null : T0,
      createdAt: T0,
      updatedAt: T0,
      ...overrides,
    })
    .returning()
    .get();
  if (!row) throw new Error("seedCopy failed");
  return row;
}

export async function seedBlock(blockerId: string, blockedId: string) {
  await db.insert(blocks).values({ blockerId, blockedId, createdAt: T0 });
}

export interface ErrorBody {
  error: { code: string; details?: unknown };
}

export async function errorCode(res: Response): Promise<string> {
  return (await res.json<ErrorBody>()).error.code;
}

/** Members created three days before T0, so the new-account limits don't apply. */
export const ESTABLISHED = { createdAt: T0 - 3 * 86_400_000 };

export interface Actor {
  user: UserRow;
  /** Call the API as this member; unsafe methods get a fresh Idempotency-Key. */
  req: (path: string, options?: CallOptions) => Promise<Response>;
}

/** An app with a capturing queue, plus a helper to act as any seeded member. */
export function marketplaceApp(envOverrides: Partial<Bindings> = {}) {
  const clock = testClock();
  const { sent, queue } = capturingQueue();
  const call = testApp(clock, { ...envOverrides, JOBS: queue });
  async function actor(overrides: Partial<UserRow> = {}): Promise<Actor> {
    const user = await seedUser("member", { ...ESTABLISHED, ...overrides });
    const cookie = await sessionFor(user);
    return {
      user,
      req: (path, options = {}) =>
        call(path, {
          cookie,
          ...options,
          headers: {
            ...(options.method && options.method !== "GET"
              ? { "Idempotency-Key": crypto.randomUUID() }
              : {}),
            ...options.headers,
          },
        }),
    };
  }
  return { clock, call, sent, queue, actor };
}

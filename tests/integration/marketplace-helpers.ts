/** Seeding helpers for marketplace integration tests (SPEC.md §8.1). */
import { newId } from "../../src/shared/ids.ts";
import { blocks, type copies, copies as copiesTable } from "../../src/worker/db/schema.ts";
import { db, T0 } from "./helpers.ts";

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

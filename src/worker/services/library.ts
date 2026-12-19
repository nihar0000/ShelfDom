/**
 * Library actions (SPEC.md §2.3.3 FR-LIB, §2.3.7 FR-OWN, §4.7.7).
 * Copies are mapped to the §4.7.1 `Copy` shape. `demandLevel` and
 * `activeLoan` are added by the routes (`withDemandLevels`, `withActiveLoans`).
 */
import { and, asc, count, desc, eq, inArray, ne, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { LIBRARY_MAX_COPIES, PRICE_MAX_CENTS } from "../../shared/constants.ts";
import { toIso } from "../../shared/dates.ts";
import type { CopyCondition, CopyVisibility } from "../../shared/enums.ts";
import { newId } from "../../shared/ids.ts";
import type {
  Copy,
  CopyDetail,
  CreateCopyInput,
  CreateCopyResponse,
  LibraryCheckResponse,
  LibraryListQuery,
  PatchCopyInput,
} from "../../shared/schemas/library.ts";
import { normalizeForMatch } from "../../shared/text.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import { copies, editions, type UserRow, users, works } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";
import {
  type EditionRow,
  editionByIsbn,
  getWorkRow,
  toEditionDto,
  toWorkDto,
  type WorkRow,
} from "./catalog/works-repo.ts";
import { closeOffersStatements, openOffersForCopy } from "./marketplace/offers.ts";
import { queueJobs } from "./notifications.ts";

export type CopyRow = typeof copies.$inferSelect;
type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;

export interface CopyWithRefs {
  copy: CopyRow;
  work: WorkRow;
  edition: EditionRow | null;
}

export function toCopyDto(config: CoversConfig, { copy, work, edition }: CopyWithRefs): Copy {
  return {
    id: copy.id,
    work: toWorkDto(config, work),
    edition: edition ? toEditionDto(config, edition, work) : null,
    visibility: copy.visibility,
    availability: copy.availability,
    condition: copy.condition,
    askingPriceCents: copy.askingPriceCents,
    sellerNotes: copy.sellerNotes,
    locationHint: copy.locationHint,
    hiddenFromProfile: copy.hiddenFromProfile,
    addedVia: copy.addedVia,
    listedAt: copy.listedAt === null ? null : toIso(copy.listedAt),
    createdAt: toIso(copy.createdAt),
    updatedAt: toIso(copy.updatedAt),
    demandLevel: null,
    activeLoan: null,
  };
}

/** Select copies with their work and edition in one query. */
function selectWithRefs(db: Db) {
  return db
    .select({ copy: copies, work: works, edition: editions })
    .from(copies)
    .innerJoin(works, eq(works.id, copies.workId))
    .leftJoin(editions, eq(editions.id, copies.editionId));
}

/** FR-LIB-06 listing rules for the copy's final state. */
export function assertListingRules(state: {
  visibility: CopyVisibility;
  condition: CopyCondition | null;
  askingPriceCents: number | null;
}): void {
  if (state.visibility === "private") return;
  if (state.condition === null) throw new AppError("CONDITION_REQUIRED");
  if (
    state.visibility === "for_sale" &&
    (state.askingPriceCents === null ||
      state.askingPriceCents < 0 ||
      state.askingPriceCents > PRICE_MAX_CENTS)
  ) {
    throw new AppError("PRICE_REQUIRED");
  }
}

/** Active copies (availability not `removed`) of one member. */
export async function activeCopyCount(db: Db, ownerId: string): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(copies)
    .where(and(eq(copies.ownerId, ownerId), ne(copies.availability, "removed")))
    .get();
  return row?.n ?? 0;
}

function memberFsa(user: UserRow): string {
  if (!user.fsa) throw new AppError("ONBOARDING_REQUIRED");
  return user.fsa;
}

async function editionForWork(db: Db, editionId: string, workId: string): Promise<EditionRow> {
  const edition = await db.select().from(editions).where(eq(editions.id, editionId)).get();
  if (!edition || edition.workId !== workId) {
    throw new AppError("VALIDATION_FAILED", undefined, [
      { path: "editionId", message: "That edition belongs to a different book." },
    ]);
  }
  return edition;
}

// ------------------------------------------------------------------- list

const LIST_CURSOR = {
  recent: z.object({ t: z.number().int(), id: z.string() }),
  title: z.object({ k: z.string(), id: z.string() }),
  author: z.object({ k: z.string(), id: z.string() }),
  rarity: z.object({ r: z.number(), id: z.string() }),
} as const;

/** FR-LIB-01: filtered, searchable, keyset-paginated library (hot query, §4.5). */
export async function listLibrary(
  db: Db,
  config: CoversConfig,
  ownerId: string,
  query: LibraryListQuery,
): Promise<Page<Copy>> {
  const filters: SQL[] = [eq(copies.ownerId, ownerId)];
  filters.push(
    query.availability
      ? eq(copies.availability, query.availability)
      : ne(copies.availability, "removed"),
  );
  if (query.visibility) filters.push(eq(copies.visibility, query.visibility));
  if (query.q) {
    const term = `%${normalizeForMatch(query.q).replace(/[%_\\]/g, "\\$&")}%`;
    const authorTerm = `%${query.q.replace(/[%_\\]/g, "\\$&")}%`;
    const match = or(
      sql`${works.normTitle} LIKE ${term} ESCAPE '\\'`,
      sql`${works.authorDisplay} LIKE ${authorTerm} ESCAPE '\\'`,
    );
    if (match) filters.push(match);
  }

  const rarityKey = sql<number>`COALESCE(${works.rarity}, -1)`;
  const authorKey = sql<string>`lower(${works.authorDisplay})`;
  let order: SQL[];
  switch (query.sort) {
    case "title": {
      if (query.cursor) {
        const c = decodeCursor(LIST_CURSOR.title, query.cursor);
        filters.push(sql`(${works.normTitle}, ${copies.id}) > (${c.k}, ${c.id})`);
      }
      order = [asc(works.normTitle), asc(copies.id)];
      break;
    }
    case "author": {
      if (query.cursor) {
        const c = decodeCursor(LIST_CURSOR.author, query.cursor);
        filters.push(sql`(${authorKey}, ${copies.id}) > (${c.k}, ${c.id})`);
      }
      order = [asc(authorKey), asc(copies.id)];
      break;
    }
    case "rarity": {
      if (query.cursor) {
        const c = decodeCursor(LIST_CURSOR.rarity, query.cursor);
        filters.push(
          sql`(${rarityKey} < ${c.r} OR (${rarityKey} = ${c.r} AND ${copies.id} > ${c.id}))`,
        );
      }
      order = [desc(rarityKey), asc(copies.id)];
      break;
    }
    default: {
      if (query.cursor) {
        const c = decodeCursor(LIST_CURSOR.recent, query.cursor);
        filters.push(sql`(${copies.createdAt}, ${copies.id}) < (${c.t}, ${c.id})`);
      }
      order = [desc(copies.createdAt), desc(copies.id)];
    }
  }

  const rows = await selectWithRefs(db)
    .where(and(...filters))
    .orderBy(...order)
    .limit(query.limit + 1);
  return toPage(
    rows,
    query.limit,
    (row) => toCopyDto(config, row),
    (row) => {
      switch (query.sort) {
        case "title":
          return { k: row.work.normTitle, id: row.copy.id };
        case "author":
          return { k: row.work.authorDisplay.toLowerCase(), id: row.copy.id };
        case "rarity":
          return { r: row.work.rarity ?? -1, id: row.copy.id };
        default:
          return { t: row.copy.createdAt, id: row.copy.id };
      }
    },
  );
}

// ------------------------------------------------------------------- create

/** First active copy of a work owned by the member (FR-LIB-08), via idx_copies_owner_work. */
async function activeCopyOf(db: Db, ownerId: string, workId: string): Promise<string | null> {
  const row = await db
    .select({ id: copies.id })
    .from(copies)
    .where(
      and(
        eq(copies.ownerId, ownerId),
        eq(copies.workId, workId),
        ne(copies.availability, "removed"),
      ),
    )
    .limit(1)
    .get();
  return row?.id ?? null;
}

export async function createCopy(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  input: CreateCopyInput,
  now: number,
): Promise<CreateCopyResponse> {
  const ownerFsa = memberFsa(user);
  const work = await getWorkRow(db, input.workId);
  if (!work) throw new AppError("WORK_NOT_FOUND");
  const edition = input.editionId ? await editionForWork(db, input.editionId, work.id) : null;
  const visibility = input.visibility ?? "private";
  const condition = input.condition ?? null;
  const askingPriceCents = input.askingPriceCents ?? null;
  assertListingRules({ visibility, condition, askingPriceCents });
  if ((await activeCopyCount(db, user.id)) >= LIBRARY_MAX_COPIES)
    throw new AppError("LIBRARY_LIMIT");
  const duplicateOf = await activeCopyOf(db, user.id, work.id);

  const id = newId("cpy", now);
  const [inserted] = await db.batch([
    db
      .insert(copies)
      .values({
        id,
        ownerId: user.id,
        workId: work.id,
        editionId: edition?.id ?? null,
        ownerFsa,
        visibility,
        condition,
        askingPriceCents,
        sellerNotes: input.sellerNotes ?? null,
        locationHint: input.locationHint ?? null,
        addedVia: input.addedVia,
        listedAt: visibility === "private" ? null : now,
        createdAt: now,
        updatedAt: now,
      })
      .returning(),
    db.update(users).set({ crestDirty: true }).where(eq(users.id, user.id)),
  ]);
  const copy = inserted[0];
  if (!copy) throw new Error("copy insert returned no row");
  if (visibility !== "private") await jobs.send({ type: "wanted.match", v: 1, copyId: copy.id });
  return { copy: toCopyDto(config, { copy, work, edition }), duplicateOf };
}

// ------------------------------------------------------------------- read

async function ownedCopy(db: Db, ownerId: string, copyId: string): Promise<CopyWithRefs> {
  const row = await selectWithRefs(db)
    .where(and(eq(copies.id, copyId), eq(copies.ownerId, ownerId)))
    .get();
  if (!row || row.copy.availability === "removed") throw new AppError("NOT_FOUND");
  return row;
}

export async function getCopyDetail(
  db: Db,
  config: CoversConfig,
  ownerId: string,
  copyId: string,
  now: number,
): Promise<CopyDetail> {
  const row = await ownedCopy(db, ownerId, copyId);
  const openOffers = await openOffersForCopy(db, config, ownerId, row.copy.id, now);
  // The route adds `loanHistory` (services/loans.ts), which imports this file.
  return { ...toCopyDto(config, row), openOffers, loanHistory: [] };
}

// ------------------------------------------------------------------- update

/**
 * FR-WANT-05: matching notifies when a copy becomes a listing or its price
 * drops (including a switch from a price to "open to offers").
 */
export function widensMatches(
  before: Pick<CopyRow, "visibility" | "askingPriceCents" | "availability">,
  after: Pick<CopyRow, "visibility" | "askingPriceCents" | "availability">,
): boolean {
  if (after.availability !== "available" || after.visibility === "private") return false;
  if (before.visibility === "private") return true;
  if (before.visibility === "for_sale" && after.visibility === "open_to_offers") return true;
  return (
    after.visibility === "for_sale" &&
    before.askingPriceCents !== null &&
    after.askingPriceCents !== null &&
    after.askingPriceCents < before.askingPriceCents
  );
}

export async function patchCopy(
  db: Db,
  config: CoversConfig,
  jobs: Queue<JobMessage>,
  ownerId: string,
  copyId: string,
  input: PatchCopyInput,
  now: number,
): Promise<Copy> {
  const current = await ownedCopy(db, ownerId, copyId);
  const { copy } = current;
  if (
    input.visibility !== undefined &&
    input.visibility !== copy.visibility &&
    copy.availability === "reserved"
  ) {
    throw new AppError("COPY_RESERVED");
  }
  const next = {
    visibility: input.visibility ?? copy.visibility,
    condition: input.condition === undefined ? copy.condition : input.condition,
    askingPriceCents:
      input.askingPriceCents === undefined ? copy.askingPriceCents : input.askingPriceCents,
  };
  assertListingRules(next);

  let edition = current.edition;
  if (input.editionId !== undefined) {
    edition =
      input.editionId === null ? null : await editionForWork(db, input.editionId, copy.workId);
  }
  // FR-LIB-07: `listed_at` is set when a private copy becomes a listing.
  const becomesListing = copy.visibility === "private" && next.visibility !== "private";
  const [updated] = await db
    .update(copies)
    .set({
      ...next,
      ...(input.sellerNotes !== undefined ? { sellerNotes: input.sellerNotes } : {}),
      ...(input.locationHint !== undefined ? { locationHint: input.locationHint } : {}),
      ...(input.hiddenFromProfile !== undefined
        ? { hiddenFromProfile: input.hiddenFromProfile }
        : {}),
      editionId: edition?.id ?? null,
      ...(becomesListing || (next.visibility !== "private" && copy.listedAt === null)
        ? { listedAt: now }
        : {}),
      updatedAt: now,
    })
    .where(eq(copies.id, copy.id))
    .returning();
  if (!updated) throw new AppError("NOT_FOUND");
  // E-6.6: a listing made private closes its open offers.
  if (copy.visibility !== "private" && updated.visibility === "private") {
    const closing = await closeOffersStatements(db, [copy.id], ownerId, now);
    await runBatch(db, closing.statements);
    await queueJobs(jobs, closing.pushes);
  }
  if (widensMatches(copy, updated))
    await jobs.send({ type: "wanted.match", v: 1, copyId: copy.id });
  return toCopyDto(config, { copy: updated, work: current.work, edition });
}

// ------------------------------------------------------------------- remove

/** FR-LIB-04: soft-remove, closing open offers with reason `unavailable`. */
export async function removeCopy(
  db: Db,
  jobs: Queue<JobMessage>,
  ownerId: string,
  copyId: string,
  now: number,
): Promise<void> {
  const { copy } = await ownedCopy(db, ownerId, copyId);
  if (copy.availability === "reserved") throw new AppError("COPY_RESERVED");
  // E-6.6 and E-6.10: offers on this copy, and swaps offering it, close as unavailable.
  const closing = await closeOffersStatements(db, [copy.id], ownerId, now);
  await runBatch(db, [
    db
      .update(copies)
      .set({ availability: "removed", updatedAt: now })
      .where(eq(copies.id, copy.id)),
    ...closing.statements,
    db.update(users).set({ crestDirty: true }).where(eq(users.id, ownerId)),
  ]);
  await queueJobs(jobs, closing.pushes);
}

// ------------------------------------------------------------------- ownership

/** FR-OWN: the member's active copies of a work (by work ID or cached ISBN). Hot query. */
export async function checkOwnership(
  db: Db,
  config: CoversConfig,
  ownerId: string,
  target: { workId?: string | undefined; isbn?: string | undefined },
): Promise<LibraryCheckResponse> {
  let workId = target.workId ?? null;
  if (!workId && target.isbn) workId = (await editionByIsbn(db, target.isbn))?.workId ?? null;
  if (!workId) return { owned: false, copies: [] };
  const rows = await ownedCopiesOfWorks(db, ownerId, [workId]);
  return { owned: rows.length > 0, copies: rows.map((row) => toCopyDto(config, row)) };
}

/** Active copies of the given works owned by one member (uses idx_copies_owner_work). */
export async function ownedCopiesOfWorks(
  db: Db,
  ownerId: string,
  workIds: readonly string[],
): Promise<CopyWithRefs[]> {
  if (workIds.length === 0) return [];
  // No ORDER BY: sorting in SQL makes SQLite pick idx_copies_owner_created and
  // filter by work row by row; the few matching rows are sorted here instead.
  const rows = await selectWithRefs(db)
    .where(
      and(
        eq(copies.ownerId, ownerId),
        inArray(copies.workId, [...workIds]),
        ne(copies.availability, "removed"),
      ),
    )
    .limit(50);
  return rows.sort((a, b) => b.copy.createdAt - a.copy.createdAt);
}

/** Work IDs (from `workIds`) the member owns an active copy of (FR-OWN-02). */
export async function ownedWorkIds(
  db: Db,
  ownerId: string,
  workIds: readonly string[],
): Promise<Set<string>> {
  if (workIds.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ workId: copies.workId })
    .from(copies)
    .where(
      and(
        eq(copies.ownerId, ownerId),
        inArray(copies.workId, [...workIds]),
        ne(copies.availability, "removed"),
      ),
    );
  return new Set(rows.map((row) => row.workId));
}

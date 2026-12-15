/**
 * Catalogue resolution (SPEC.md §2.3.5 FR-CAT-04 to FR-CAT-07, FR-SCAN-09).
 * - `matchScanItems`: score each extracted title against cached works first,
 *   then Open Library, then Google Books (when enabled).
 * - `searchBooks`: local FTS5 first, Open Library merged in when it finds < 5.
 * - `lookupIsbn`: D1, then Open Library, then Google Books.
 */
import { and, eq, inArray, ne } from "drizzle-orm";
import { popularity } from "../../../shared/crest.ts";
import {
  bestCandidate,
  type CandidateScore,
  classifyMatch,
  MATCH_SCORE_THRESHOLD,
  type MatchStatus,
  outranks,
  REVIEW_SCORE_THRESHOLD,
} from "../../../shared/fuzzy.ts";
import { normKey } from "../../../shared/text.ts";
import type { Db } from "../../db/client.ts";
import { copies } from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { AppError } from "../../lib/app-error.ts";
import { type SubrequestBudget, UpstreamError } from "../../lib/upstream.ts";
import {
  type GoogleVolume,
  isGoogleBooksEnabled,
  volumeByIsbn,
  volumesByTitleAuthor,
} from "./google-books.ts";
import {
  getEditionByIsbn,
  getWork,
  type OlSearchDoc,
  searchByQuery,
  searchByTitleAuthor,
} from "./open-library.ts";
import {
  applyOlWork,
  type EditionRow,
  editionByIsbn,
  getWorkRow,
  searchLocal,
  upsertGoogleEdition,
  upsertGoogleVolumes,
  upsertOlDocs,
  upsertOlEdition,
  type WorkRow,
  worksByNormKeys,
} from "./works-repo.ts";

// ---------------------------------------------------------------- scan matching

export interface ItemToMatch {
  id: string;
  rawTitle: string;
  rawAuthor: string | null;
  aiConfidence: number;
}

export interface ItemMatch {
  itemId: string;
  status: MatchStatus;
  score: number | null;
  workId: string | null;
  isDuplicate: boolean;
}

/**
 * Worst-case subrequests to match one item upstream (FR-CAT-11): two Open
 * Library searches (title + author, then title alone) and one Google Books
 * search, 3 each.
 */
export const SUBREQUESTS_PER_ITEM = 9;

interface CandidateFields {
  title: string;
  authors: string[];
  hasCover: boolean;
  popularity: number | null;
}

type Candidate =
  | ({ kind: "local"; row: WorkRow } & CandidateFields)
  | ({ kind: "ol"; doc: OlSearchDoc } & CandidateFields)
  | ({ kind: "gb"; volume: GoogleVolume } & CandidateFields);

const fromRow = (row: WorkRow): Candidate => ({
  kind: "local",
  row,
  title: row.title,
  authors: row.authors,
  hasCover: row.coverId !== null || row.coverUrl !== null,
  popularity: popularity(row),
});
const fromDoc = (doc: OlSearchDoc): Candidate => ({
  kind: "ol",
  doc,
  title: doc.title,
  authors: doc.author_name ?? [],
  hasCover: doc.cover_i !== undefined,
  popularity: popularity({
    readinglogCount: doc.readinglog_count ?? null,
    ratingsCount: doc.ratings_count ?? null,
    editionCount: doc.edition_count ?? null,
  }),
});
const fromVolume = (volume: GoogleVolume): Candidate => ({
  kind: "gb",
  volume,
  title: volume.volumeInfo.title,
  authors: volume.volumeInfo.authors ?? [],
  hasCover: volume.volumeInfo.imageLinks?.thumbnail !== undefined,
  popularity: null,
});

interface Best {
  candidate: Candidate;
  score: CandidateScore;
}

function pick(item: ItemToMatch, candidates: readonly Candidate[]): Best | null {
  return bestCandidate(item.rawTitle, item.rawAuthor, candidates);
}

/** FR-CAT-04 order across sources; `a` (searched first) wins a full tie. */
const better = (title: string, a: Best | null, b: Best | null) =>
  !a ? b : !b ? a : outranks(title, b, a) ? b : a;

/**
 * Match up to `items.length` items, stopping early when the subrequest budget
 * can't cover another upstream lookup. Returns the matches made; items left out
 * stay `pending` for the caller to re-queue. Upstream failures propagate so the
 * queue retries the message.
 */
export async function matchScanItems(
  db: Db,
  config: AppConfig,
  ownerId: string,
  items: readonly ItemToMatch[],
  now: number,
  budget: SubrequestBudget,
  reserve: number,
): Promise<ItemMatch[]> {
  const local = await worksByNormKeys(
    db,
    items.map((item) => normKey(item.rawTitle, item.rawAuthor)),
  );
  budget.spend();
  const localCandidates = local.map(fromRow);

  const chosen = new Map<string, Best | null>();
  for (const item of items) {
    let best = pick(item, localCandidates);
    if (!best || best.score.score < MATCH_SCORE_THRESHOLD) {
      if (budget.remaining - reserve < SUBREQUESTS_PER_ITEM) break;
      let docs = await searchByTitleAuthor(config, item.rawTitle, item.rawAuthor, budget);
      // FR-CAT-11: catalogue author spellings vary, so retry by title alone.
      if (docs.length === 0 && item.rawAuthor)
        docs = await searchByTitleAuthor(config, item.rawTitle, null, budget);
      best = better(item.rawTitle, best, pick(item, docs.map(fromDoc)));
      if ((!best || best.score.score < REVIEW_SCORE_THRESHOLD) && isGoogleBooksEnabled(config)) {
        const volumes = await volumesByTitleAuthor(config, item.rawTitle, item.rawAuthor, budget);
        best = better(item.rawTitle, best, pick(item, volumes.map(fromVolume)));
      }
    }
    chosen.set(item.id, best);
  }

  // Cache only the works actually chosen (FR-CAT-02), in one batch per source.
  const keepers = [...chosen.entries()].flatMap(([itemId, best]) => {
    if (!best) return [];
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item || classifyMatch(best.score.score, item.aiConfidence) === "unmatched") return [];
    return [best.candidate];
  });
  const olRows = await upsertOlDocs(
    db,
    keepers.flatMap((c) => (c.kind === "ol" ? [c.doc] : [])),
    now,
  );
  const gbRows = await upsertGoogleVolumes(
    db,
    keepers.flatMap((c) => (c.kind === "gb" ? [c.volume] : [])),
    now,
  );
  budget.spend(4);

  const workIdOf = (candidate: Candidate): string | null => {
    if (candidate.kind === "local") return candidate.row.id;
    if (candidate.kind === "ol") return olRows.get(candidate.doc.key)?.id ?? null;
    return gbRows.get(candidate.volume.id)?.id ?? null;
  };

  const results: ItemMatch[] = [];
  for (const item of items) {
    if (!chosen.has(item.id)) continue;
    const best = chosen.get(item.id) ?? null;
    const status = best ? classifyMatch(best.score.score, item.aiConfidence) : "unmatched";
    results.push({
      itemId: item.id,
      status,
      score: best?.score.score ?? null,
      workId: best && status !== "unmatched" ? workIdOf(best.candidate) : null,
      isDuplicate: false,
    });
  }

  // E-2.5: flag works already on the member's shelf (idx_copies_owner_work).
  const matchedIds = [...new Set(results.flatMap((r) => (r.workId ? [r.workId] : [])))];
  if (matchedIds.length > 0) {
    const owned = await db
      .selectDistinct({ workId: copies.workId })
      .from(copies)
      .where(
        and(
          eq(copies.ownerId, ownerId),
          inArray(copies.workId, matchedIds),
          ne(copies.availability, "removed"),
        ),
      );
    budget.spend();
    const ownedSet = new Set(owned.map((row) => row.workId));
    for (const result of results)
      result.isDuplicate = result.workId !== null && ownedSet.has(result.workId);
  }
  return results;
}

// ---------------------------------------------------------------- book search

export const LOCAL_SEARCH_ENOUGH = 5;

/** FR-CAT-06: local results first, Open Library merged (de-duplicated by work key). */
export async function searchBooks(
  db: Db,
  config: AppConfig,
  q: string,
  limit: number,
  now: number,
): Promise<WorkRow[]> {
  const local = await searchLocal(db, q, limit);
  if (local.length >= LOCAL_SEARCH_ENOUGH) return local;
  let docs: OlSearchDoc[];
  try {
    docs = await searchByQuery(config, q, 10);
  } catch (error) {
    if (error instanceof UpstreamError) {
      if (local.length > 0) return local;
      throw new AppError("UPSTREAM_FAILED");
    }
    throw error;
  }
  const seen = new Set(local.flatMap((row) => (row.olWorkKey ? [row.olWorkKey] : [])));
  const fresh = docs.filter((doc) => !seen.has(doc.key));
  const rows = await upsertOlDocs(db, fresh, now);
  const merged = [...local];
  for (const doc of fresh) {
    const row = rows.get(doc.key);
    if (row && merged.length < limit) merged.push(row);
  }
  return merged;
}

// ---------------------------------------------------------------- ISBN lookup

export interface IsbnResult {
  work: WorkRow;
  edition: EditionRow;
}

/** FR-CAT-07 lookup of a valid ISBN-13. Throws `BOOK_NOT_FOUND` or `UPSTREAM_FAILED`. */
export async function lookupIsbn(
  db: Db,
  config: AppConfig,
  isbn13: string,
  now: number,
): Promise<IsbnResult> {
  const cached = await editionByIsbn(db, isbn13);
  if (cached) {
    const work = await getWorkRow(db, cached.workId);
    if (work) return { work, edition: cached };
  }

  let upstreamFailed = false;
  try {
    const result = await lookupOpenLibrary(db, config, isbn13, now);
    if (result) return result;
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error;
    upstreamFailed = true;
  }
  try {
    const volume = await volumeByIsbn(config, isbn13);
    if (volume) {
      const rows = await upsertGoogleVolumes(db, [volume], now);
      const work = rows.get(volume.id);
      if (work) {
        const edition = await upsertGoogleEdition(db, work.id, isbn13, volume, now);
        return { work, edition };
      }
    }
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error;
    upstreamFailed = true;
  }
  throw new AppError(upstreamFailed ? "UPSTREAM_FAILED" : "BOOK_NOT_FOUND");
}

async function lookupOpenLibrary(
  db: Db,
  config: AppConfig,
  isbn13: string,
  now: number,
): Promise<IsbnResult | null> {
  const olEdition = await getEditionByIsbn(config, isbn13);
  const workKey = olEdition?.works?.[0]?.key;
  if (!olEdition || !workKey) return null;

  // The search index carries author names and popularity fields; the work
  // record carries the description.
  const [doc] = await searchByQuery(config, `isbn:${isbn13}`, 1);
  const olWork = await getWork(config, workKey);
  const base: OlSearchDoc | null =
    doc && doc.key === workKey
      ? doc
      : olWork
        ? {
            key: workKey,
            title: olWork.title,
            ...(olWork.subtitle ? { subtitle: olWork.subtitle } : {}),
            ...(olWork.covers?.[0] && olWork.covers[0] > 0 ? { cover_i: olWork.covers[0] } : {}),
          }
        : null;
  if (!base) return null;
  const rows = await upsertOlDocs(db, [base], now);
  let work = rows.get(workKey);
  if (!work) return null;
  if (olWork) {
    await applyOlWork(db, work, olWork, now);
    work = (await getWorkRow(db, work.id)) ?? work;
  }
  const edition = await upsertOlEdition(db, work.id, isbn13, olEdition, now);
  return { work, edition };
}

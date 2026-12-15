/**
 * Catalogue cache in D1 (SPEC.md FR-CAT-02, FR-CAT-03, FR-CAT-08, FR-CAT-10,
 * §4.4.2): every work and edition a member touches is stored, refreshed at most
 * every 30 days, and mapped to the §4.7.1 `Work` and `Edition` shapes.
 */
import { eq, inArray, sql } from "drizzle-orm";
import { rarity } from "../../../shared/crest.ts";
import { DAY_MS } from "../../../shared/dates.ts";
import { newId } from "../../../shared/ids.ts";
import { isbn13To10 } from "../../../shared/isbn.ts";
import type { Cover, Edition, Work } from "../../../shared/schemas/books.ts";
import { normKey, normTitle, slugify } from "../../../shared/text.ts";
import type { Db } from "../../db/client.ts";
import { editions, works } from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { type GoogleVolume, googleThumbnail } from "./google-books.ts";
import { editionFormat, type OlEdition, type OlSearchDoc, type OlWork } from "./open-library.ts";

export type WorkRow = typeof works.$inferSelect;
export type EditionRow = typeof editions.$inferSelect;

export const WORK_REFRESH_MS = 30 * DAY_MS;
const TITLE_MAX = 300;
const DESCRIPTION_MAX = 4000;
/** D1 allows 100 bound parameters per statement; keep IN lists well under it. */
const IN_CHUNK = 90;

type CoversConfig = Pick<AppConfig, "COVERS_BASE_URL">;

/** FR-CAT-08: cover-ID URLs straight from the covers host (never re-hosted). */
export function coverFromId(config: CoversConfig, coverId: number): Cover {
  const url = (size: "S" | "M" | "L") => `${config.COVERS_BASE_URL}/b/id/${coverId}-${size}.jpg`;
  return { small: url("S"), medium: url("M"), large: url("L") };
}

function coverOf(config: CoversConfig, coverId: number | null, coverUrl: string | null) {
  if (coverId !== null) return coverFromId(config, coverId);
  if (coverUrl !== null) return { small: coverUrl, medium: coverUrl, large: coverUrl };
  return null;
}

export function toWorkDto(config: CoversConfig, row: WorkRow): Work {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    authors: row.authors,
    firstPublishYear: row.firstPublishYear,
    cover: coverOf(config, row.coverId, row.coverUrl),
    slug: row.slug,
    description: row.description,
    rarity: row.rarity,
  };
}

export function toEditionDto(config: CoversConfig, row: EditionRow, work?: WorkRow): Edition {
  return {
    id: row.id,
    workId: row.workId,
    isbn13: row.isbn13,
    publisher: row.publisher,
    publishDate: row.publishDate,
    format: row.format,
    pageCount: row.pageCount,
    cover:
      row.coverId !== null
        ? coverFromId(config, row.coverId)
        : work
          ? coverOf(config, work.coverId, work.coverUrl)
          : null,
  };
}

function derivedFields(title: string, authors: readonly string[]) {
  return {
    normTitle: normTitle(title),
    normKey: normKey(title, authors[0] ?? null),
    slug: slugify(title),
    authorDisplay: authors.join(", "),
  };
}

const clip = (value: string | undefined, max: number) =>
  value === undefined ? null : value.slice(0, max);

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Upsert Open Library search docs (one statement each, one batch); returns rows by key. */
export async function upsertOlDocs(
  db: Db,
  docs: readonly OlSearchDoc[],
  now: number,
): Promise<Map<string, WorkRow>> {
  const unique = [...new Map(docs.map((doc) => [doc.key, doc])).values()];
  const statements = unique.map((doc) => {
    const title = doc.title.slice(0, TITLE_MAX);
    const authors = doc.author_name ?? [];
    const popularityFields = {
      readinglogCount: doc.readinglog_count ?? null,
      ratingsCount: doc.ratings_count ?? null,
      editionCount: doc.edition_count ?? null,
    };
    const fields = {
      title,
      subtitle: clip(doc.subtitle, TITLE_MAX),
      authors,
      firstPublishYear: doc.first_publish_year ?? null,
      coverId: doc.cover_i ?? null,
      ...popularityFields,
      rarity: rarity(popularityFields),
      ...derivedFields(title, authors),
      fetchedAt: now,
      updatedAt: now,
    };
    return db
      .insert(works)
      .values({
        id: newId("wrk", now),
        olWorkKey: doc.key,
        source: "openlibrary",
        createdAt: now,
        ...fields,
      })
      .onConflictDoUpdate({ target: works.olWorkKey, set: fields });
  });
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
  return worksByOlKeys(
    db,
    unique.map((doc) => doc.key),
  );
}

export async function worksByOlKeys(
  db: Db,
  keys: readonly string[],
): Promise<Map<string, WorkRow>> {
  const out = new Map<string, WorkRow>();
  for (const chunk of chunks(keys, IN_CHUNK)) {
    const rows = await db.select().from(works).where(inArray(works.olWorkKey, chunk));
    for (const row of rows) if (row.olWorkKey) out.set(row.olWorkKey, row);
  }
  return out;
}

/** Upsert Google Books volumes; returns rows by volume ID. */
export async function upsertGoogleVolumes(
  db: Db,
  volumes: readonly GoogleVolume[],
  now: number,
): Promise<Map<string, WorkRow>> {
  const unique = [...new Map(volumes.map((volume) => [volume.id, volume])).values()];
  const statements = unique.map((volume) => {
    const info = volume.volumeInfo;
    const title = info.title.slice(0, TITLE_MAX);
    const authors = info.authors ?? [];
    const year = info.publishedDate ? Number.parseInt(info.publishedDate.slice(0, 4), 10) : NaN;
    const fields = {
      title,
      subtitle: clip(info.subtitle, TITLE_MAX),
      authors,
      firstPublishYear: Number.isFinite(year) ? year : null,
      coverUrl: googleThumbnail(volume),
      description: clip(info.description, DESCRIPTION_MAX),
      ...derivedFields(title, authors),
      fetchedAt: now,
      updatedAt: now,
    };
    return db
      .insert(works)
      .values({
        id: newId("wrk", now),
        googleVolumeId: volume.id,
        source: "googlebooks",
        createdAt: now,
        ...fields,
      })
      .onConflictDoUpdate({ target: works.googleVolumeId, set: fields });
  });
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
  const out = new Map<string, WorkRow>();
  for (const chunk of chunks(
    unique.map((volume) => volume.id),
    IN_CHUNK,
  )) {
    const rows = await db.select().from(works).where(inArray(works.googleVolumeId, chunk));
    for (const row of rows) if (row.googleVolumeId) out.set(row.googleVolumeId, row);
  }
  return out;
}

/** Refresh a cached work from its Open Library work record (FR-CAT-02). */
export async function applyOlWork(
  db: Db,
  row: WorkRow,
  olWork: OlWork,
  now: number,
): Promise<void> {
  const title = olWork.title.slice(0, TITLE_MAX);
  await db
    .update(works)
    .set({
      title,
      subtitle: clip(olWork.subtitle, TITLE_MAX),
      description: clip(olWork.description, DESCRIPTION_MAX),
      coverId: olWork.covers?.find((id) => id > 0) ?? row.coverId,
      subjects: (olWork.subjects ?? []).slice(0, 20),
      ...derivedFields(title, row.authors),
      fetchedAt: now,
      updatedAt: now,
    })
    .where(eq(works.id, row.id));
}

export function isStale(row: WorkRow, now: number): boolean {
  return now - row.fetchedAt > WORK_REFRESH_MS;
}

export async function getWorkRow(db: Db, workId: string): Promise<WorkRow | null> {
  return (await db.select().from(works).where(eq(works.id, workId)).get()) ?? null;
}

export async function getWorkRows(
  db: Db,
  workIds: readonly string[],
): Promise<Map<string, WorkRow>> {
  const out = new Map<string, WorkRow>();
  for (const chunk of chunks([...new Set(workIds)], IN_CHUNK)) {
    const rows = await db.select().from(works).where(inArray(works.id, chunk));
    for (const row of rows) out.set(row.id, row);
  }
  return out;
}

/** Cached works whose `norm_key` is one of the given keys (local matching candidates). */
export async function worksByNormKeys(db: Db, keys: readonly string[]): Promise<WorkRow[]> {
  const out: WorkRow[] = [];
  for (const chunk of chunks([...new Set(keys)], IN_CHUNK)) {
    out.push(...(await db.select().from(works).where(inArray(works.normKey, chunk))));
  }
  return out;
}

/** FTS5 query: each token as a quoted prefix term, all required. */
export function ftsQuery(q: string): string | null {
  const tokens = q
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0)
    .slice(0, 8);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token.replaceAll('"', '""')}"*`).join(" ");
}

/** FR-CAT-06 local full-text search over cached works, best match first. */
export async function searchLocal(db: Db, q: string, limit: number): Promise<WorkRow[]> {
  const match = ftsQuery(q);
  if (!match) return [];
  const ranked = await db.all<{ rid: number }>(
    sql`SELECT rowid AS rid FROM works_fts WHERE works_fts MATCH ${match} ORDER BY rank LIMIT ${limit}`,
  );
  if (ranked.length === 0) return [];
  const rows = await db
    .select()
    .from(works)
    .where(
      inArray(
        works.rid,
        ranked.map((row) => row.rid),
      ),
    );
  const order = new Map(ranked.map((row, index) => [row.rid, index]));
  return rows.sort((a, b) => (order.get(a.rid) ?? 0) - (order.get(b.rid) ?? 0));
}

export async function editionByIsbn(db: Db, isbn13: string): Promise<EditionRow | null> {
  return (await db.select().from(editions).where(eq(editions.isbn13, isbn13)).get()) ?? null;
}

export async function editionsOfWork(db: Db, workId: string, limit: number): Promise<EditionRow[]> {
  return db.select().from(editions).where(eq(editions.workId, workId)).limit(limit);
}

export async function getEditionRow(db: Db, editionId: string): Promise<EditionRow | null> {
  return (await db.select().from(editions).where(eq(editions.id, editionId)).get()) ?? null;
}

/** Store an Open Library edition for a work; returns the edition row. */
export async function upsertOlEdition(
  db: Db,
  workId: string,
  isbn13: string,
  edition: OlEdition,
  now: number,
): Promise<EditionRow> {
  const fields = {
    workId,
    isbn13,
    isbn10: isbn13To10(isbn13),
    olEditionKey: edition.key,
    title: clip(edition.title, TITLE_MAX),
    publisher: clip(edition.publishers?.[0], 200),
    publishDate: clip(edition.publish_date, 40),
    pageCount: edition.number_of_pages ?? null,
    format: editionFormat(edition.physical_format),
    coverId: edition.covers?.find((id) => id > 0) ?? null,
    fetchedAt: now,
  };
  await db
    .insert(editions)
    .values({ id: newId("edn", now), createdAt: now, ...fields })
    .onConflictDoUpdate({ target: editions.isbn13, set: fields });
  const row = await editionByIsbn(db, isbn13);
  if (!row) throw new Error("edition upsert did not persist");
  return row;
}

/** Store a Google Books volume as an edition of its work; returns the edition row. */
export async function upsertGoogleEdition(
  db: Db,
  workId: string,
  isbn13: string,
  volume: GoogleVolume,
  now: number,
): Promise<EditionRow> {
  const info = volume.volumeInfo;
  const fields = {
    workId,
    isbn13,
    isbn10: isbn13To10(isbn13),
    title: clip(info.title, TITLE_MAX),
    publisher: clip(info.publisher, 200),
    publishDate: clip(info.publishedDate, 40),
    pageCount: info.pageCount ?? null,
    fetchedAt: now,
  };
  await db
    .insert(editions)
    .values({ id: newId("edn", now), createdAt: now, ...fields })
    .onConflictDoUpdate({ target: editions.isbn13, set: fields });
  const row = await editionByIsbn(db, isbn13);
  if (!row) throw new Error("edition upsert did not persist");
  return row;
}

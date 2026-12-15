/**
 * Shelf scans (SPEC.md §2.3.4 FR-SCAN, E-2.x, §3.5 J2, §4.7.8, §4.8 `scan.resolve`).
 * The photo exists only in memory during `startScan` (FR-SCAN-07): it is sent to
 * Gemini and never stored, queued or logged.
 */
import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  LIBRARY_MAX_COPIES,
  SCAN_IMAGE_MAX_BYTES,
  SCAN_RESOLVE_CHUNK,
} from "../../shared/constants.ts";
import { DAY_MS, dayBucket, MINUTE_MS, toIso } from "../../shared/dates.ts";
import { newId } from "../../shared/ids.ts";
import type { Copy } from "../../shared/schemas/library.ts";
import {
  type ConfirmScanInput,
  type ConfirmScanResponse,
  type Scan,
  type ScanItem,
  type ScanQuota,
  type ScanSummary,
  scanLocationHint,
} from "../../shared/schemas/scans.ts";
import type { Db } from "../db/client.ts";
import { copies, scanItems, scans, type UserRow, users } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { ScanResolveMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import { decodeCursor, type Page, toPage } from "../lib/pagination.ts";
import type { SubrequestBudget } from "../lib/upstream.ts";
import { aiBudgetAvailable, nextUtcMidnight } from "./ai/budget.ts";
import { GeminiFailedError } from "./ai/gemini.ts";
import { extractShelf } from "./ai/scan-extract.ts";
import { matchScanItems } from "./catalog/resolver.ts";
import { getWorkRows, toWorkDto, type WorkRow } from "./catalog/works-repo.ts";
import { activeCopyCount, toCopyDto } from "./library.ts";

type ScanRow = typeof scans.$inferSelect;
type ScanItemRow = typeof scanItems.$inferSelect;
export type ImageType = "image/jpeg" | "image/webp";

// ------------------------------------------------------------------- image checks

/** FR-SCAN-03 magic bytes: `FF D8 FF` (JPEG) or `RIFF....WEBP` (WebP). */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Validate the upload; throws the §4.7.8 errors. */
export function checkImage(contentType: string | undefined, bytes: Uint8Array): ImageType {
  const declared = contentType?.split(";")[0]?.trim().toLowerCase();
  if (declared !== "image/jpeg" && declared !== "image/webp")
    throw new AppError("UNSUPPORTED_MEDIA_TYPE");
  if (bytes.byteLength > SCAN_IMAGE_MAX_BYTES) throw new AppError("PAYLOAD_TOO_LARGE");
  const actual = sniffImage(bytes);
  if (actual === null || actual !== declared) throw new AppError("IMAGE_INVALID");
  return actual;
}

// ------------------------------------------------------------------- quota

async function scansUsedToday(db: Db, ownerId: string, now: number): Promise<number> {
  const row = await db
    .select({ n: count() })
    .from(scans)
    .where(
      and(
        eq(scans.ownerId, ownerId),
        eq(scans.countsTowardQuota, true),
        sql`${scans.createdAt} >= ${dayBucket(now) * DAY_MS}`,
      ),
    )
    .get();
  return row?.n ?? 0;
}

export async function scanQuota(
  db: Db,
  config: AppConfig,
  ownerId: string,
  now: number,
): Promise<ScanQuota> {
  const [usedToday, globalAvailable] = await Promise.all([
    scansUsedToday(db, ownerId, now),
    aiBudgetAvailable(db, config, now),
  ]);
  return {
    usedToday,
    limit: config.SCAN_DAILY_LIMIT_PER_USER,
    resetsAt: toIso(nextUtcMidnight(now)),
    globalAvailable,
  };
}

// ------------------------------------------------------------------- DTOs

function toItemDto(
  config: AppConfig,
  scan: ScanRow,
  item: ScanItemRow,
  workById: ReadonlyMap<string, WorkRow>,
): ScanItem {
  const work = item.matchWorkId ? workById.get(item.matchWorkId) : undefined;
  return {
    id: item.id,
    position: item.position,
    rawTitle: item.rawTitle,
    rawAuthor: item.rawAuthor,
    aiConfidence: item.aiConfidence,
    row: item.rowIndex,
    orderInRow: item.orderInRow,
    status: item.status,
    match:
      work && item.matchScore !== null
        ? { work: toWorkDto(config, work), score: item.matchScore }
        : null,
    isDuplicate: item.isDuplicate,
    locationHint: scanLocationHint(
      scan.shelfLabel,
      item.rowIndex,
      item.orderInRow,
      scan.maxRow ?? item.rowIndex,
    ),
  };
}

async function toScanDto(db: Db, config: AppConfig, scan: ScanRow): Promise<Scan> {
  const items = await db
    .select()
    .from(scanItems)
    .where(eq(scanItems.scanId, scan.id))
    .orderBy(scanItems.position);
  const workById = await getWorkRows(
    db,
    items.flatMap((item) => (item.matchWorkId ? [item.matchWorkId] : [])),
  );
  return {
    id: scan.id,
    shelfLabel: scan.shelfLabel,
    status: scan.status,
    imageQuality: scan.imageQuality,
    detectedCount: scan.detectedCount,
    resolvedCount: scan.resolvedCount,
    items: items.map((item) => toItemDto(config, scan, item, workById)),
    createdAt: toIso(scan.createdAt),
  };
}

async function ownedScan(db: Db, ownerId: string, scanId: string): Promise<ScanRow> {
  const scan = await db
    .select()
    .from(scans)
    .where(and(eq(scans.id, scanId), eq(scans.ownerId, ownerId)))
    .get();
  if (!scan) throw new AppError("NOT_FOUND");
  return scan;
}

export async function getScan(
  db: Db,
  config: AppConfig,
  ownerId: string,
  scanId: string,
): Promise<Scan> {
  return toScanDto(db, config, await ownedScan(db, ownerId, scanId));
}

const scanCursorSchema = z.object({ t: z.number().int(), id: z.string() });

export async function listScans(
  db: Db,
  ownerId: string,
  query: { status: ScanRow["status"]; limit: number; cursor?: string | undefined },
): Promise<Page<ScanSummary>> {
  const filters = [eq(scans.ownerId, ownerId), eq(scans.status, query.status)];
  if (query.cursor) {
    const c = decodeCursor(scanCursorSchema, query.cursor);
    filters.push(sql`(${scans.createdAt}, ${scans.id}) < (${c.t}, ${c.id})`);
  }
  const rows = await db
    .select()
    .from(scans)
    .where(and(...filters))
    .orderBy(desc(scans.createdAt), desc(scans.id))
    .limit(query.limit + 1);
  return toPage(
    rows,
    query.limit,
    (row) => ({
      id: row.id,
      shelfLabel: row.shelfLabel,
      status: row.status,
      detectedCount: row.detectedCount,
      createdAt: toIso(row.createdAt),
    }),
    (row) => ({ t: row.createdAt, id: row.id }),
  );
}

// ------------------------------------------------------------------- upload

export interface StartScanInput {
  db: Db;
  config: AppConfig;
  clock: () => number;
  user: UserRow;
  shelfLabel: string;
  image: { mimeType: ImageType; bytes: Uint8Array };
  enqueue: (messages: ScanResolveMessage[]) => Promise<void>;
}

/** §3.5 J2: quota and budget checks, extraction, items, `scan.resolve` jobs. */
export async function startScan(input: StartScanInput): Promise<Scan> {
  const { db, config, user } = input;
  const now = input.clock();
  if (user.scanNoticeAckAt === null) throw new AppError("SCAN_NOTICE_REQUIRED");
  if ((await scansUsedToday(db, user.id, now)) >= config.SCAN_DAILY_LIMIT_PER_USER) {
    throw new AppError("SCAN_QUOTA_EXCEEDED", undefined, {
      resetsAt: toIso(nextUtcMidnight(now)),
    });
  }
  if (!(await aiBudgetAvailable(db, config, now))) {
    throw new AppError("AI_BUDGET_EXHAUSTED", undefined, {
      resetsAt: toIso(nextUtcMidnight(now)),
    });
  }

  // The row exists before the AI call so the 15-minute cron can fail it if this
  // request dies mid-way.
  const scanId = newId("scn", now);
  await db.insert(scans).values({
    id: scanId,
    ownerId: user.id,
    shelfLabel: input.shelfLabel,
    status: "extracting",
    model: config.GEMINI_MODEL,
    createdAt: now,
    updatedAt: now,
  });

  let extraction: Awaited<ReturnType<typeof extractShelf>>["extraction"];
  try {
    ({ extraction } = await extractShelf({
      db,
      config,
      clock: input.clock,
      image: input.image,
    }));
  } catch (error) {
    const code =
      error instanceof GeminiFailedError
        ? "AI_FAILED"
        : error instanceof AppError
          ? error.code
          : "INTERNAL";
    const failedAt = input.clock();
    await db
      .update(scans)
      .set({ status: "failed", errorCode: code, latencyMs: failedAt - now, updatedAt: failedAt })
      .where(eq(scans.id, scanId));
    if (error instanceof GeminiFailedError) throw new AppError("AI_FAILED", undefined, { scanId });
    if (error instanceof AppError && error.code === "AI_BUDGET_EXHAUSTED") {
      throw new AppError("AI_BUDGET_EXHAUSTED", undefined, {
        resetsAt: toIso(nextUtcMidnight(now)),
      });
    }
    throw error;
  }

  const doneAt = input.clock();
  const books = extraction.books;
  const itemRows = books.map((book, index) => ({
    id: newId("sci", doneAt),
    scanId,
    position: index + 1,
    rawTitle: book.title,
    rawAuthor: book.author,
    aiConfidence: book.confidence,
    rowIndex: book.row,
    orderInRow: book.order,
    updatedAt: doneAt,
  }));
  const scanUpdate = db
    .update(scans)
    .set({
      // E-2.2 / E-2.10: zero detections is a finished scan that costs no quota.
      status: books.length === 0 ? "ready" : "resolving",
      imageQuality: extraction.quality,
      detectedCount: books.length,
      maxRow: books.length === 0 ? null : Math.max(...books.map((book) => book.row)),
      countsTowardQuota: books.length > 0,
      latencyMs: doneAt - now,
      updatedAt: doneAt,
    })
    .where(eq(scans.id, scanId));
  await db.batch([scanUpdate, ...itemRows.map((row) => db.insert(scanItems).values(row))]);

  if (itemRows.length > 0) {
    const messages: ScanResolveMessage[] = [];
    for (let i = 0; i < itemRows.length; i += SCAN_RESOLVE_CHUNK) {
      messages.push({
        type: "scan.resolve",
        v: 1,
        scanId,
        itemIds: itemRows.slice(i, i + SCAN_RESOLVE_CHUNK).map((row) => row.id),
      });
    }
    await input.enqueue(messages);
  }
  return getScan(db, config, user.id, scanId);
}

// ------------------------------------------------------------------- resolve job

/**
 * `scan.resolve`: match the still-pending items of a chunk. Returns the item IDs
 * the subrequest budget couldn't cover, for the caller to re-queue.
 */
export async function resolveScanChunk(
  db: Db,
  config: AppConfig,
  message: ScanResolveMessage,
  now: number,
  budget: SubrequestBudget,
): Promise<string[]> {
  const scan = await db.select().from(scans).where(eq(scans.id, message.scanId)).get();
  if (scan?.status !== "resolving") return [];
  const pending = await db
    .select()
    .from(scanItems)
    .where(
      and(
        eq(scanItems.scanId, scan.id),
        inArray(scanItems.id, message.itemIds),
        eq(scanItems.status, "pending"),
      ),
    );
  if (pending.length > 0) {
    const matches = await matchScanItems(
      db,
      config,
      scan.ownerId,
      pending.map((item) => ({
        id: item.id,
        rawTitle: item.rawTitle,
        rawAuthor: item.rawAuthor,
        aiConfidence: item.aiConfidence,
      })),
      now,
      budget,
      2,
    );
    const updates = matches.map((match) =>
      db
        .update(scanItems)
        .set({
          status: match.status,
          matchWorkId: match.workId,
          matchScore: match.score,
          isDuplicate: match.isDuplicate,
          updatedAt: now,
        })
        .where(and(eq(scanItems.id, match.itemId), eq(scanItems.status, "pending"))),
    );
    const [first, ...rest] = updates;
    if (first) await db.batch([first, ...rest]);
    const done = new Set(matches.map((match) => match.itemId));
    const leftover = pending.filter((item) => !done.has(item.id)).map((item) => item.id);
    await finishScanIfResolved(db, scan.id, now);
    return leftover;
  }
  await finishScanIfResolved(db, scan.id, now);
  return [];
}

/** Set `resolved_count`, and `ready` once no item is pending (safe under concurrent chunks). */
async function finishScanIfResolved(db: Db, scanId: string, now: number): Promise<void> {
  await db.run(sql`
    UPDATE scans SET
      resolved_count = (SELECT count(*) FROM scan_items WHERE scan_id = ${scanId} AND status <> 'pending'),
      status = CASE
        WHEN NOT EXISTS (SELECT 1 FROM scan_items WHERE scan_id = ${scanId} AND status = 'pending')
        THEN 'ready' ELSE status END,
      updated_at = ${now}
    WHERE id = ${scanId} AND status = 'resolving'`);
}

// ------------------------------------------------------------------- confirm

/** FR-SCAN-11, FR-SCAN-12: create the selected copies in one batch. */
export async function confirmScan(
  db: Db,
  config: AppConfig,
  user: UserRow,
  scanId: string,
  input: ConfirmScanInput,
  now: number,
): Promise<ConfirmScanResponse> {
  if (!user.fsa) throw new AppError("ONBOARDING_REQUIRED");
  const scan = await ownedScan(db, user.id, scanId);
  if (scan.status !== "ready") throw new AppError("SCAN_NOT_READY");
  const items = await db.select().from(scanItems).where(eq(scanItems.scanId, scan.id));
  const itemById = new Map(items.map((item) => [item.id, item]));

  const toAdd: { item: ScanItemRow; workId: string }[] = [];
  for (const choice of input.items) {
    const item = itemById.get(choice.itemId);
    if (!item) {
      throw new AppError("VALIDATION_FAILED", undefined, [
        { path: "items", message: "An item doesn't belong to this scan." },
      ]);
    }
    if (choice.action !== "add") continue;
    const workId = choice.workId ?? item.matchWorkId;
    if (!workId) {
      throw new AppError("VALIDATION_FAILED", undefined, [
        { path: "items", message: "Choose a book for each item you add." },
      ]);
    }
    toAdd.push({ item, workId });
  }
  const workById = await getWorkRows(
    db,
    toAdd.map((entry) => entry.workId),
  );
  if (toAdd.some((entry) => !workById.has(entry.workId))) throw new AppError("WORK_NOT_FOUND");
  if ((await activeCopyCount(db, user.id)) + toAdd.length > LIBRARY_MAX_COPIES)
    throw new AppError("LIBRARY_LIMIT");

  const maxRow = scan.maxRow ?? 1;
  const newCopies = toAdd.map(({ item, workId }) => ({
    id: newId("cpy", now),
    ownerId: user.id,
    workId,
    ownerFsa: user.fsa as string,
    visibility: "private" as const,
    addedVia: "shelf_scan" as const,
    scanId: scan.id,
    locationHint: scanLocationHint(scan.shelfLabel, item.rowIndex, item.orderInRow, maxRow),
    createdAt: now,
    updatedAt: now,
    itemId: item.id,
  }));
  const addedIds = new Set(newCopies.map((copy) => copy.itemId));
  const skippedIds = items.filter((item) => !addedIds.has(item.id)).map((item) => item.id);

  await db.batch([
    db
      .update(scans)
      .set({ status: "confirmed", updatedAt: now })
      .where(and(eq(scans.id, scan.id), eq(scans.status, "ready"))),
    ...newCopies.map(({ itemId: _itemId, ...copy }) => db.insert(copies).values(copy)),
    ...newCopies.map((copy) =>
      db
        .update(scanItems)
        .set({
          status: "added",
          createdCopyId: copy.id,
          matchWorkId: copy.workId,
          updatedAt: now,
        })
        .where(eq(scanItems.id, copy.itemId)),
    ),
    ...(skippedIds.length > 0
      ? [
          db
            .update(scanItems)
            .set({ status: "skipped", updatedAt: now })
            .where(inArray(scanItems.id, skippedIds)),
        ]
      : []),
    db.update(users).set({ crestDirty: true }).where(eq(users.id, user.id)),
  ]);

  const created: Copy[] = [];
  if (newCopies.length > 0) {
    const rows = await db
      .select()
      .from(copies)
      .where(
        and(
          eq(copies.scanId, scan.id),
          eq(copies.ownerId, user.id),
          ne(copies.availability, "removed"),
        ),
      );
    for (const copy of rows) {
      const work = workById.get(copy.workId);
      if (work) created.push(toCopyDto(config, { copy, work, edition: null }));
    }
  }
  return { created: newCopies.length, copies: created };
}

/** 15-minute cron: scans stuck in `extracting` for over 10 minutes become `failed`. */
export async function expireStuckScans(db: Db, now: number): Promise<number> {
  const cutoff = now - 10 * MINUTE_MS;
  const rows = await db
    .update(scans)
    .set({ status: "failed", errorCode: "AI_FAILED", updatedAt: now })
    .where(and(eq(scans.status, "extracting"), sql`${scans.createdAt} < ${cutoff}`))
    .returning({ id: scans.id });
  return rows.length;
}

/**
 * Tales (SPEC.md §2.3.17 FR-TALE-02, 03, 07, 08; §4.7.6 tale routes). The
 * writing itself runs in the `tale.generate` job (`jobs/tale-generate.ts`).
 */
import { eq } from "drizzle-orm";
import { DAY_MS, MINUTE_MS, toIso } from "../../shared/dates.ts";
import type { Tale } from "../../shared/schemas/tales.ts";
import type { Db } from "../db/client.ts";
import { tales } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import { aiBudgetAvailable, nextUtcMidnight } from "./ai/budget.ts";
import { getWorkRow } from "./catalog/works-repo.ts";

/** FR-TALE-02: an unavailable Tale can be retried after this long. */
export const TALE_RETRY_AFTER_MS = 30 * DAY_MS;
/** A Tale stuck in `generating` this long (lost job) can be requested again. */
export const TALE_STALE_GENERATING_MS = 10 * MINUTE_MS;

type TaleRow = typeof tales.$inferSelect;

export function toTaleDto(row: TaleRow): Tale {
  const ready = row.status === "ready";
  return {
    workId: row.workId,
    status: row.status,
    hook: ready ? row.hook : null,
    facts: ready ? (row.facts ?? []) : [],
    backstory: ready ? row.backstory : null,
    sources: ready ? (row.sources ?? []) : [],
    generatedAt: row.generatedAt === null ? null : toIso(row.generatedAt),
    retryAfter: row.retryAfter === null ? null : toIso(row.retryAfter),
  };
}

/** `GET /books/:workId/tale`: public (FR-TALE-07). */
export async function getTale(db: Db, workId: string): Promise<Tale> {
  const row = await db.select().from(tales).where(eq(tales.workId, workId)).get();
  if (!row) throw new AppError("TALE_NOT_FOUND");
  return toTaleDto(row);
}

/**
 * `POST /books/:workId/tale` (members only, FR-TALE-07). Ready → 200; otherwise
 * the Tale is (re)queued and 202 returned. FR-TALE-08: no budget, no request.
 */
export async function requestTale(
  db: Db,
  config: Pick<AppConfig, "GEMINI_DAILY_REQUEST_BUDGET">,
  jobs: Queue<JobMessage>,
  workId: string,
  now: number,
): Promise<{ status: 200 | 202; tale: Tale }> {
  if (!(await getWorkRow(db, workId))) throw new AppError("WORK_NOT_FOUND");
  const row = await db.select().from(tales).where(eq(tales.workId, workId)).get();
  if (row?.status === "ready") return { status: 200, tale: toTaleDto(row) };
  if (row?.status === "generating" && row.updatedAt > now - TALE_STALE_GENERATING_MS)
    return { status: 202, tale: toTaleDto(row) };
  if (row?.status === "unavailable" && row.retryAfter !== null && row.retryAfter > now)
    throw new AppError("TALE_RETRY_LATER", undefined, { retryAfter: toIso(row.retryAfter) });
  if (!(await aiBudgetAvailable(db, config, now)))
    throw new AppError("AI_BUDGET_EXHAUSTED", undefined, {
      resetsAt: toIso(nextUtcMidnight(now)),
    });

  const generating = {
    status: "generating" as const,
    hook: null,
    facts: null,
    backstory: null,
    sources: null,
    attempts: 0,
    retryAfter: null,
    updatedAt: now,
  };
  const saved = await db
    .insert(tales)
    .values({ workId, createdAt: now, ...generating })
    .onConflictDoUpdate({ target: tales.workId, set: generating })
    .returning()
    .get();
  await jobs.send({ type: "tale.generate", v: 1, workId });
  return { status: 202, tale: toTaleDto(saved) };
}

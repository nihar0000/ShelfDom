/**
 * `tale.generate` (SPEC.md §4.8, FR-TALE-01 to 04): gather the Open Library
 * description and a matching Wikipedia summary, ask Gemini for the Tale, and
 * store it as `ready` or `unavailable`. Skips unless the Tale is `generating`.
 */
import { and, eq } from "drizzle-orm";
import { TALE_SOURCES, type TaleSource } from "../../shared/schemas/tales.ts";
import type { Db } from "../db/client.ts";
import { tales } from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import type { Logger } from "../lib/logger.ts";
import type { SubrequestBudget } from "../lib/upstream.ts";
import { GeminiFailedError } from "../services/ai/gemini.ts";
import { type WrittenTale, writeTale } from "../services/ai/tale-writer.ts";
import { getWorkRow } from "../services/catalog/works-repo.ts";
import { TALE_RETRY_AFTER_MS } from "../services/tales.ts";
import { findWikipediaSource } from "../services/wiki/wikipedia.ts";

const OPEN_LIBRARY_SITE = "https://openlibrary.org";

export async function handleTaleGenerate(
  db: Db,
  config: AppConfig,
  workId: string,
  clock: () => number,
  logger: Logger,
  budget: SubrequestBudget,
): Promise<void> {
  const row = await db.select().from(tales).where(eq(tales.workId, workId)).get();
  if (row?.status !== "generating") return;
  const work = await getWorkRow(db, workId);
  if (!work) {
    await db.delete(tales).where(eq(tales.workId, workId));
    return;
  }

  const description = work.olWorkKey && work.description?.trim() ? work.description.trim() : null;
  const wikipedia = await findWikipediaSource(config, work, budget);
  const sources: TaleSource[] = [
    ...(description && work.olWorkKey
      ? [
          {
            title: "Open Library",
            url: `${OPEN_LIBRARY_SITE}${work.olWorkKey}`,
            licence: TALE_SOURCES.openLibrary.licence,
          },
        ]
      : []),
    ...(wikipedia
      ? [
          {
            title: `Wikipedia: ${wikipedia.title}`,
            url: wikipedia.url,
            licence: TALE_SOURCES.wikipedia.licence,
          },
        ]
      : []),
  ];

  let written: WrittenTale | null = null;
  if (sources.length > 0) {
    try {
      written = await writeTale(
        { db, config, clock },
        {
          title: work.title,
          authors: work.authors,
          firstPublishYear: work.firstPublishYear,
          openLibraryDescription: description,
          wikipedia,
        },
      );
    } catch (error) {
      if (error instanceof GeminiFailedError) {
        written = null; // FR-TALE-02: two invalid answers → unavailable
      } else if (
        error instanceof AppError &&
        (error.code === "AI_BUDGET_EXHAUSTED" || error.code === "SERVICE_UNAVAILABLE")
      ) {
        // FR-TALE-08: nothing was written; members can ask again once there is budget.
        await db.delete(tales).where(and(eq(tales.workId, workId), eq(tales.status, "generating")));
        logger.warn("tale_skipped", { reason: error.code });
        return;
      } else {
        throw error;
      }
    }
  }

  const now = clock();
  await db
    .update(tales)
    .set(
      written
        ? {
            status: "ready",
            hook: written.hook,
            facts: written.facts,
            backstory: written.backstory,
            sources,
            model: config.GEMINI_MODEL,
            generatedAt: now,
            retryAfter: null,
            updatedAt: now,
          }
        : { status: "unavailable", retryAfter: now + TALE_RETRY_AFTER_MS, updatedAt: now },
    )
    .where(and(eq(tales.workId, workId), eq(tales.status, "generating")));
  logger.info("tale_generated", { status: written ? "ready" : "unavailable" });
}

/**
 * English Wikipedia source for Tales (SPEC.md FR-TALE-01): search
 * "{title} {author last name}", accept a page only if its title scores ≥ 85
 * against the work title (token-set ratio) and its summary names the author.
 */
import { z } from "zod";
import { tokenSetRatio } from "../../../shared/fuzzy.ts";
import { normAuthorLastName, normalizeForMatch, normTitle } from "../../../shared/text.ts";
import type { AppConfig } from "../../env.ts";
import { catalogueUserAgent, getJson, type SubrequestBudget } from "../../lib/upstream.ts";

const TIMEOUT_MS = 5_000;
/** FR-TALE-01 title threshold. */
export const WIKI_TITLE_MIN_SCORE = 85;
const SEARCH_LIMIT = 5;

const searchSchema = z.object({
  pages: z.array(z.object({ key: z.string(), title: z.string() })),
});
const summarySchema = z.object({
  type: z.string(),
  title: z.string(),
  extract: z.string().default(""),
  content_urls: z.object({ desktop: z.object({ page: z.string().url() }) }),
});

export interface WikipediaSource {
  title: string;
  extract: string;
  url: string;
}

type WikiConfig = Pick<
  AppConfig,
  "WIKIPEDIA_BASE_URL" | "APP_DOMAIN" | "OPEN_LIBRARY_CONTACT_EMAIL"
>;

/** "Dune (novel)" → "Dune" for scoring; disambiguators aren't part of the title. */
function pageTitle(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, "");
}

export async function findWikipediaSource(
  config: WikiConfig,
  work: { title: string; authors: readonly string[] },
  budget?: SubrequestBudget,
): Promise<WikipediaSource | null> {
  const lastName = normAuthorLastName(work.authors[0]);
  const options = {
    service: "wikipedia",
    timeoutMs: TIMEOUT_MS,
    userAgent: catalogueUserAgent(config),
    ...(budget ? { budget } : {}),
  };
  const query = encodeURIComponent(`${work.title} ${lastName}`.trim());
  const search = await getJson(
    `${config.WIKIPEDIA_BASE_URL}/w/rest.php/v1/search/title?q=${query}&limit=${SEARCH_LIMIT}`,
    searchSchema,
    options,
  );
  const target = normTitle(work.title);
  const candidate = search?.pages.find(
    (page) => tokenSetRatio(normTitle(pageTitle(page.title)), target) >= WIKI_TITLE_MIN_SCORE,
  );
  if (!candidate) return null;

  const summary = await getJson(
    `${config.WIKIPEDIA_BASE_URL}/api/rest_v1/page/summary/${encodeURIComponent(candidate.key)}`,
    summarySchema,
    options,
  );
  if (!summary || summary.type === "disambiguation" || !summary.extract) return null;
  // The extract must name the author, so a same-titled page about something else is rejected.
  if (lastName && !` ${normalizeForMatch(summary.extract)} `.includes(` ${lastName} `)) return null;
  return {
    title: summary.title,
    extract: summary.extract,
    url: summary.content_urls.desktop.page,
  };
}

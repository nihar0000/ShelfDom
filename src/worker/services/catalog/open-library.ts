/**
 * Open Library client (SPEC.md §4.9, FR-CAT-01, FR-CAT-06, FR-CAT-07, FR-CAT-09).
 * Primary metadata source: search, editions by ISBN and works.
 */
import { z } from "zod";
import type { AppConfig } from "../../env.ts";
import { catalogueUserAgent, getJson, type SubrequestBudget } from "../../lib/upstream.ts";

const TIMEOUT_MS = 8_000;
const SERVICE = "open_library";
export const SEARCH_FIELDS =
  "key,title,subtitle,author_name,first_publish_year,cover_i,edition_count,readinglog_count,ratings_count";

const searchDocSchema = z.object({
  key: z.string().regex(/^\/works\/OL\d+W$/),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  author_name: z.array(z.string()).optional(),
  first_publish_year: z.number().int().optional(),
  cover_i: z.number().int().positive().optional(),
  edition_count: z.number().int().optional(),
  readinglog_count: z.number().int().optional(),
  ratings_count: z.number().int().optional(),
});
export type OlSearchDoc = z.infer<typeof searchDocSchema>;

// Unknown or malformed docs are dropped rather than failing the whole search.
const searchResponseSchema = z.object({
  docs: z.array(z.unknown()).transform((docs) =>
    docs.flatMap((doc) => {
      const parsed = searchDocSchema.safeParse(doc);
      return parsed.success ? [parsed.data] : [];
    }),
  ),
});

const textValue = z
  .union([z.string(), z.object({ value: z.string() })])
  .transform((value) => (typeof value === "string" ? value : value.value));

const editionSchema = z.object({
  key: z.string().regex(/^\/books\/OL\d+M$/),
  title: z.string().optional(),
  publishers: z.array(z.string()).optional(),
  publish_date: z.string().optional(),
  number_of_pages: z.number().int().positive().optional(),
  physical_format: z.string().optional(),
  covers: z.array(z.number().int()).optional(),
  isbn_13: z.array(z.string()).optional(),
  isbn_10: z.array(z.string()).optional(),
  works: z.array(z.object({ key: z.string().regex(/^\/works\/OL\d+W$/) })).optional(),
});
export type OlEdition = z.infer<typeof editionSchema>;

const workSchema = z.object({
  key: z.string().regex(/^\/works\/OL\d+W$/),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  description: textValue.optional(),
  covers: z.array(z.number().int()).optional(),
  subjects: z.array(z.string()).optional(),
});
export type OlWork = z.infer<typeof workSchema>;

type OlConfig = Pick<
  AppConfig,
  "OPEN_LIBRARY_BASE_URL" | "APP_DOMAIN" | "OPEN_LIBRARY_CONTACT_EMAIL"
>;

function options(config: OlConfig, budget?: SubrequestBudget) {
  return {
    service: SERVICE,
    timeoutMs: TIMEOUT_MS,
    userAgent: catalogueUserAgent(config),
    ...(budget ? { budget } : {}),
  };
}

/** `search.json?title=&author=&fields=…&limit=5` (scan matching). */
export async function searchByTitleAuthor(
  config: OlConfig,
  title: string,
  author: string | null,
  budget?: SubrequestBudget,
): Promise<OlSearchDoc[]> {
  const params = new URLSearchParams({ title, fields: SEARCH_FIELDS, limit: "5" });
  if (author) params.set("author", author);
  const result = await getJson(
    `${config.OPEN_LIBRARY_BASE_URL}/search.json?${params}`,
    searchResponseSchema,
    options(config, budget),
  );
  return result?.docs ?? [];
}

/** `search.json?q=&fields=…&limit=10` (book search, and ISBN → work). */
export async function searchByQuery(
  config: OlConfig,
  q: string,
  limit = 10,
  budget?: SubrequestBudget,
): Promise<OlSearchDoc[]> {
  const params = new URLSearchParams({ q, fields: SEARCH_FIELDS, limit: String(limit) });
  const result = await getJson(
    `${config.OPEN_LIBRARY_BASE_URL}/search.json?${params}`,
    searchResponseSchema,
    options(config, budget),
  );
  return result?.docs ?? [];
}

/** `/isbn/{isbn}.json` (redirects followed); null when unknown. */
export async function getEditionByIsbn(
  config: OlConfig,
  isbn13: string,
  budget?: SubrequestBudget,
): Promise<OlEdition | null> {
  return getJson(
    `${config.OPEN_LIBRARY_BASE_URL}/isbn/${isbn13}.json`,
    editionSchema,
    options(config, budget),
  );
}

/** `{workKey}.json`; null when unknown. */
export async function getWork(
  config: OlConfig,
  workKey: string,
  budget?: SubrequestBudget,
): Promise<OlWork | null> {
  return getJson(
    `${config.OPEN_LIBRARY_BASE_URL}${workKey}.json`,
    workSchema,
    options(config, budget),
  );
}

/** Map Open Library's free-text physical format to the §4.3 edition formats. */
export function editionFormat(
  physicalFormat: string | undefined,
): "hardcover" | "paperback" | "mass_market" | "other" | null {
  if (!physicalFormat) return null;
  const value = physicalFormat.toLowerCase();
  if (value.includes("mass market")) return "mass_market";
  if (value.includes("hardcover") || value.includes("hardback")) return "hardcover";
  if (value.includes("paperback") || value.includes("softcover")) return "paperback";
  return "other";
}

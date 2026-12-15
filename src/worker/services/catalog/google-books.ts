/**
 * Google Books fallback (SPEC.md §4.9, FR-CAT-01, FR-CAT-07). Used only when
 * `GOOGLE_BOOKS_API_KEY` is set; every function returns [] / null otherwise.
 */
import { z } from "zod";
import type { AppConfig } from "../../env.ts";
import { getJson, type SubrequestBudget } from "../../lib/upstream.ts";

const BASE_URL = "https://www.googleapis.com/books/v1/volumes";
const TIMEOUT_MS = 8_000;

const volumeSchema = z.object({
  id: z.string().min(1).max(64),
  volumeInfo: z.object({
    title: z.string().min(1),
    subtitle: z.string().optional(),
    authors: z.array(z.string()).optional(),
    publisher: z.string().optional(),
    publishedDate: z.string().optional(),
    description: z.string().optional(),
    pageCount: z.number().int().positive().optional(),
    industryIdentifiers: z.array(z.object({ type: z.string(), identifier: z.string() })).optional(),
    imageLinks: z.object({ thumbnail: z.string().optional() }).optional(),
  }),
});
export type GoogleVolume = z.infer<typeof volumeSchema>;

const volumesResponseSchema = z.object({
  items: z
    .array(z.unknown())
    .optional()
    .transform((items) =>
      (items ?? []).flatMap((item) => {
        const parsed = volumeSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
});

type GbConfig = Pick<AppConfig, "GOOGLE_BOOKS_API_KEY">;

async function volumes(
  config: GbConfig,
  q: string,
  budget?: SubrequestBudget,
): Promise<GoogleVolume[]> {
  if (!config.GOOGLE_BOOKS_API_KEY) return [];
  const params = new URLSearchParams({ q, key: config.GOOGLE_BOOKS_API_KEY, maxResults: "5" });
  const result = await getJson(`${BASE_URL}?${params}`, volumesResponseSchema, {
    service: "google_books",
    timeoutMs: TIMEOUT_MS,
    ...(budget ? { budget } : {}),
  });
  return result?.items ?? [];
}

export function isGoogleBooksEnabled(config: GbConfig): boolean {
  return config.GOOGLE_BOOKS_API_KEY !== null;
}

/** `q=isbn:{isbn}`. */
export async function volumeByIsbn(
  config: GbConfig,
  isbn13: string,
  budget?: SubrequestBudget,
): Promise<GoogleVolume | null> {
  const [first] = await volumes(config, `isbn:${isbn13}`, budget);
  return first ?? null;
}

/** `q=intitle:{t}+inauthor:{a}`. */
export async function volumesByTitleAuthor(
  config: GbConfig,
  title: string,
  author: string | null,
  budget?: SubrequestBudget,
): Promise<GoogleVolume[]> {
  const q = author ? `intitle:${title} inauthor:${author}` : `intitle:${title}`;
  return volumes(config, q, budget);
}

/** An https thumbnail URL from Google Books, or null (FR-CAT-08: never re-hosted). */
export function googleThumbnail(volume: GoogleVolume): string | null {
  const thumbnail = volume.volumeInfo.imageLinks?.thumbnail;
  if (!thumbnail) return null;
  const https = thumbnail.replace(/^http:\/\//, "https://");
  return https.startsWith("https://") ? https : null;
}

export function volumeIsbn13(volume: GoogleVolume): string | null {
  return (
    volume.volumeInfo.industryIdentifiers?.find((id) => id.type === "ISBN_13")?.identifier ?? null
  );
}

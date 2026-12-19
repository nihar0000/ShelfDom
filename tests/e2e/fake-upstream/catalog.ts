/**
 * Fake Gemini and Open Library responses for end-to-end tests (SPEC.md §8.1).
 * Gemini "reads" the same three spines from the fixture shelf photo, or writes
 * a Tale when the prompt asks for one; Open Library knows those works, one
 * ISBN for E2E-03 and the M5 shelf below; Wikipedia summarises any known work.
 */

/** What the fake Gemini sees on the fixture photo (`tests/e2e/fixtures/shelf.jpg`). */
export const FIXTURE_SPINES = [
  { title: "The Name of the Wind", author: "Patrick Rothfuss", row: 1, order: 1, confidence: 0.96 },
  { title: "Dune", author: "Frank Herbert", row: 1, order: 2, confidence: 0.93 },
  { title: "Middlemarch", author: "George Eliot", row: 2, order: 1, confidence: 0.9 },
] as const;

const BASE_WORKS = [
  {
    key: "/works/OL27448W",
    title: "The Name of the Wind",
    author_name: ["Patrick Rothfuss"],
    first_publish_year: 2007,
    readinglog_count: 4200,
    edition_count: 60,
  },
  {
    key: "/works/OL893415W",
    title: "Dune",
    author_name: ["Frank Herbert"],
    first_publish_year: 1965,
    readinglog_count: 9100,
    edition_count: 140,
  },
  {
    key: "/works/OL1097647W",
    title: "Middlemarch",
    author_name: ["George Eliot"],
    first_publish_year: 1871,
    readinglog_count: 2600,
    edition_count: 300,
  },
  {
    key: "/works/OL66554W",
    title: "Pride and Prejudice",
    author_name: ["Jane Austen"],
    first_publish_year: 1813,
    readinglog_count: 12000,
    edition_count: 900,
  },
] as const;

/**
 * M5 shelf (E2E-05 to E2E-07): twelve lesser-read classics, each with its own
 * ISBN, so a library can reach the Crest's ten-work minimum (FR-CREST-03).
 */
const SHELF_TITLES = [
  ["Emma", "Jane Austen", 1815],
  ["Persuasion", "Jane Austen", 1817],
  ["Ivanhoe", "Walter Scott", 1819],
  ["Walden", "Henry David Thoreau", 1854],
  ["Cranford", "Elizabeth Gaskell", 1853],
  ["Kidnapped", "Robert Louis Stevenson", 1886],
  ["Waverley", "Walter Scott", 1814],
  ["Silas Marner", "George Eliot", 1861],
  ["Moby Dick", "Herman Melville", 1851],
  ["Frankenstein", "Mary Shelley", 1818],
  ["Lorna Doone", "R. D. Blackmore", 1869],
  ["Ruth", "Elizabeth Gaskell", 1853],
] as const;

function isbn13(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return `${first12}${(10 - (sum % 10)) % 10}`;
}

export const SHELF = SHELF_TITLES.map(([title, author, year], index) => ({
  title,
  isbn: isbn13(`9780000001${String(index).padStart(2, "0")}`),
  work: {
    key: `/works/OL9${String(index).padStart(4, "0")}W`,
    title,
    author_name: [author],
    first_publish_year: year,
    readinglog_count: 20 + index * 15,
    edition_count: 12,
  },
}));

const WORKS = [...BASE_WORKS, ...SHELF.map((book) => book.work)];

export const E2E_ISBN = "9780141439518";

const EDITIONS: Record<string, object> = {
  [E2E_ISBN]: {
    key: "/books/OL21490567M",
    title: "Pride and Prejudice",
    publishers: ["Penguin Classics"],
    publish_date: "2003",
    number_of_pages: 480,
    physical_format: "Paperback",
    works: [{ key: "/works/OL66554W" }],
  },
  ...Object.fromEntries(
    SHELF.map((book, index) => [
      book.isbn,
      {
        key: `/books/OL9${String(index).padStart(4, "0")}M`,
        title: book.title,
        publishers: ["Shelfdom Test Press"],
        publish_date: String(book.work.first_publish_year),
        number_of_pages: 320,
        physical_format: "Paperback",
        works: [{ key: book.work.key }],
      },
    ]),
  ),
};

const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .trim();

/** Opening words of the Tale prompt (§13.3), free of quotes (JSON escapes them); anything else is a scan. */
export const TALE_PROMPT_START = "You write short, accurate";

const TALE_BACKSTORY = Array.from(
  { length: 9 },
  () => "The author drafted this story over several seasons and revised it with care.",
).join(" ");

export function geminiResponse(prompt: string): object {
  const answer = prompt.includes(TALE_PROMPT_START)
    ? {
        insufficient: false,
        hook: "A quiet classic with a long and curious history.",
        facts: [
          "It first appeared in print in the nineteenth century. [2]",
          "Readers have kept it in print ever since. [2]",
          "It has been adapted for stage and screen. [2]",
        ],
        backstory: TALE_BACKSTORY,
      }
    : { quality: "good", books: FIXTURE_SPINES };
  const text = JSON.stringify(answer);
  return { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] };
}

function workForWikiKey(key: string) {
  return WORKS.find((work) => work.title.replace(/ /g, "_") === key);
}

/** Wikipedia `GET /w/rest.php/v1/search/title?q=` → the known works named in the query. */
export function wikiSearch(params: URLSearchParams): object {
  const query = ` ${norm(params.get("q") ?? "")} `;
  const pages = WORKS.filter((work) => query.includes(` ${norm(work.title)} `)).map((work) => ({
    key: work.title.replace(/ /g, "_"),
    title: work.title,
  }));
  return { pages };
}

/** Wikipedia `GET /api/rest_v1/page/summary/{key}`, or null (404). */
export function wikiSummary(key: string): object | null {
  const work = workForWikiKey(key);
  if (!work) return null;
  return {
    type: "standard",
    title: work.title,
    extract: `${work.title} is a novel by ${work.author_name[0]}, first published in ${work.first_publish_year}. It has been adapted for stage and screen.`,
    content_urls: { desktop: { page: `https://en.wikipedia.org/wiki/${key}` } },
  };
}

/** `GET /search.json` (title/author or q, including `q=isbn:…`). */
export function olSearch(params: URLSearchParams): object {
  const q = params.get("q");
  if (q?.startsWith("isbn:")) {
    const edition = EDITIONS[q.slice(5)] as { works: { key: string }[] } | undefined;
    const work = WORKS.find((candidate) => candidate.key === edition?.works[0]?.key);
    return { docs: work ? [work] : [] };
  }
  const needle = norm(params.get("title") ?? q ?? "");
  const docs = needle
    ? WORKS.filter((work) => norm(work.title).includes(needle) || needle.includes(norm(work.title)))
    : [];
  return { docs };
}

/** `GET /isbn/{isbn}.json` → edition, or null (404). */
export function olEdition(isbn: string): object | null {
  return EDITIONS[isbn] ?? null;
}

/** `GET /works/{id}.json` → work record, or null (404). */
export function olWork(path: string): object | null {
  const work = WORKS.find((candidate) => candidate.key === path);
  return work ? { key: work.key, title: work.title, description: `${work.title}, a novel.` } : null;
}

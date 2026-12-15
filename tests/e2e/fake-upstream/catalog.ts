/**
 * Fake Gemini and Open Library responses for end-to-end tests (SPEC.md §8.1).
 * Gemini always "reads" the same three spines from the fixture shelf photo;
 * Open Library knows those works plus one ISBN for E2E-03.
 */

/** What the fake Gemini sees on the fixture photo (`tests/e2e/fixtures/shelf.jpg`). */
export const FIXTURE_SPINES = [
  { title: "The Name of the Wind", author: "Patrick Rothfuss", row: 1, order: 1, confidence: 0.96 },
  { title: "Dune", author: "Frank Herbert", row: 1, order: 2, confidence: 0.93 },
  { title: "Middlemarch", author: "George Eliot", row: 2, order: 1, confidence: 0.9 },
] as const;

const WORKS = [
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
};

const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .trim();

export function geminiResponse(): object {
  const text = JSON.stringify({ quality: "good", books: FIXTURE_SPINES });
  return { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] };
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

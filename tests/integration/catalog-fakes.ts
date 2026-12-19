/**
 * Fake Gemini, Open Library and Google Books for integration tests (SPEC.md §8.1),
 * plus a capturing `JOBS` queue and a runner for queued `scan.resolve` jobs.
 */
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import { normKey, normTitle, slugify } from "../../src/shared/text.ts";
import { works } from "../../src/worker/db/schema.ts";
import type { Bindings } from "../../src/worker/env.ts";
import { handleQueue } from "../../src/worker/jobs/consumer.ts";
import type { JobMessage } from "../../src/worker/jobs/messages.ts";
import { db, T0 } from "./helpers.ts";

export interface FakeBook {
  title: string;
  author?: string | null;
  row: number;
  order: number;
  confidence: number;
}

export type GeminiReply =
  | { kind: "books"; quality?: "good" | "blurry" | "too_dark" | "no_books"; books: FakeBook[] }
  | { kind: "status"; status: number }
  | { kind: "invalid-json" }
  /** Any JSON answer, for example a Tale (§13.3). */
  | { kind: "json"; value: unknown }
  | { kind: "blocked" }
  | { kind: "timeout" };

export interface OlDoc {
  key: string;
  title: string;
  author_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
  readinglog_count?: number;
  edition_count?: number;
}

export interface CatalogFakes {
  /** Replies for the next Gemini calls, in order (default: one `no_books` reply). */
  gemini: GeminiReply[];
  geminiBodies: string[];
  /** Open Library search docs returned for a request (default: none). */
  olSearch: (params: URLSearchParams) => OlDoc[];
  olSearchCalls: URLSearchParams[];
  olIsbn: Record<string, { edition: Record<string, unknown> } | undefined>;
  olWorks: Record<string, Record<string, unknown> | undefined>;
  olStatus: number;
  /** User-Agent of every Open Library request (FR-CAT-09). */
  olUserAgents: (string | null)[];
  /** Wikipedia title search results per query (default: none). */
  wikiSearch: (q: string) => { key: string; title: string }[];
  /** Wikipedia summaries by page key. */
  wikiSummaries: Record<string, { type?: string; title: string; extract: string } | undefined>;
  /** Emails accepted by the fake Resend API. */
  emails: {
    to: string;
    subject: string;
    html: string;
    text: string;
    headers?: Record<string, string>;
  }[];
  restore(): void;
}

export function catalogFakes(): CatalogFakes {
  const state: CatalogFakes = {
    gemini: [],
    geminiBodies: [],
    olSearch: () => [],
    olSearchCalls: [],
    olIsbn: {},
    olWorks: {},
    olStatus: 200,
    olUserAgents: [],
    wikiSearch: () => [],
    wikiSummaries: {},
    emails: [],
    restore: () => spy.mockRestore(),
  };
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.host === "generativelanguage.googleapis.com") {
      state.geminiBodies.push(String(init?.body));
      const reply = state.gemini.shift() ?? { kind: "books", quality: "no_books", books: [] };
      if (reply.kind === "status") return new Response("error", { status: reply.status });
      if (reply.kind === "timeout") throw new DOMException("timed out", "TimeoutError");
      if (reply.kind === "blocked")
        return Response.json({ promptFeedback: { blockReason: "SAFETY" } });
      const text =
        reply.kind === "invalid-json"
          ? "{ not json"
          : reply.kind === "json"
            ? JSON.stringify(reply.value)
            : JSON.stringify({ quality: reply.quality ?? "good", books: reply.books });
      return Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
      });
    }
    if (url.href === "https://api.resend.com/emails") {
      state.emails.push(JSON.parse(String(init?.body)));
      return Response.json({ id: crypto.randomUUID() });
    }
    if (url.host === "en.wikipedia.org") {
      if (url.pathname === "/w/rest.php/v1/search/title")
        return Response.json({ pages: state.wikiSearch(url.searchParams.get("q") ?? "") });
      const key = decodeURIComponent(url.pathname.replace("/api/rest_v1/page/summary/", ""));
      const summary = state.wikiSummaries[key];
      return summary
        ? Response.json({
            type: summary.type ?? "standard",
            title: summary.title,
            extract: summary.extract,
            content_urls: { desktop: { page: `https://en.wikipedia.org/wiki/${key}` } },
          })
        : new Response("not found", { status: 404 });
    }
    if (url.host === "openlibrary.org") {
      state.olUserAgents.push(new Headers(init?.headers).get("User-Agent"));
      if (state.olStatus !== 200) return new Response("error", { status: state.olStatus });
      if (url.pathname === "/search.json") {
        state.olSearchCalls.push(url.searchParams);
        return Response.json({ docs: state.olSearch(url.searchParams) });
      }
      const isbn = url.pathname.match(/^\/isbn\/(\d+)\.json$/)?.[1];
      if (isbn) {
        const hit = state.olIsbn[isbn];
        return hit ? Response.json(hit.edition) : new Response("not found", { status: 404 });
      }
      const work = state.olWorks[url.pathname.replace(/\.json$/, "")];
      return work ? Response.json(work) : new Response("not found", { status: 404 });
    }
    throw new Error(`Unexpected outbound fetch in test: ${url.href}`);
  });
  return state;
}

/** A `JOBS` binding that records messages instead of queueing them. */
export function capturingQueue() {
  const sent: JobMessage[] = [];
  const queue = {
    send: async (body: JobMessage) => {
      sent.push(body);
    },
    sendBatch: async (messages: Iterable<{ body: JobMessage }>) => {
      for (const message of messages) sent.push(message.body);
    },
  } as unknown as Bindings["JOBS"];
  return { sent, queue };
}

/** Run every captured job through the real consumer until the queue is empty. */
export async function drainJobs(
  sent: JobMessage[],
  queue: Bindings["JOBS"],
  now: () => number,
): Promise<{ acked: number; retried: number }> {
  let acked = 0;
  let retried = 0;
  for (let round = 0; round < 20 && sent.length > 0; round++) {
    const bodies = sent.splice(0, 10);
    const messages = bodies.map((body, index) => ({
      id: `msg-${round}-${index}`,
      timestamp: new Date(now()),
      body,
      attempts: 1,
      ack: () => {
        acked += 1;
      },
      retry: () => {
        retried += 1;
      },
    }));
    await handleQueue(
      { queue: "shelfdom-jobs", messages, ackAll: () => {}, retryAll: () => {} } as never,
      { ...env, JOBS: queue },
      now,
    );
  }
  return { acked, retried };
}

/** Bytes that pass the JPEG magic-byte check (FR-SCAN-03). */
export function jpegBytes(size = 2048): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  for (let i = 4; i < size; i++) bytes[i] = (i * 31) % 251;
  return bytes;
}

/** A cached Open Library work. */
let seq = 0;
export async function seedWork(
  title: string,
  author: string,
  extra: Partial<typeof works.$inferInsert> = {},
) {
  seq += 1;
  const id = newId("wrk", T0);
  await db.insert(works).values({
    id,
    olWorkKey: `/works/OL${700000 + seq}W`,
    title,
    authors: [author],
    authorDisplay: author,
    normTitle: normTitle(title),
    normKey: normKey(title, author),
    slug: slugify(title),
    source: "openlibrary",
    fetchedAt: T0,
    createdAt: T0,
    updatedAt: T0,
    ...extra,
  });
  return id;
}

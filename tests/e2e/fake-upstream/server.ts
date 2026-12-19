/**
 * Fake upstream for end-to-end tests (SPEC.md §8.1), port 9100: Resend (M2),
 * Gemini and Open Library (M3), Wikipedia (M5).
 * - `POST /emails` (Resend API shape) stores the message.
 * - `GET /__emails?to=` returns stored messages for an address, newest last.
 * - `POST /v1beta/models/{model}:generateContent` (Gemini) reads the fixture spines,
 *   or writes a Tale after a short pause (so E2E-07 can see "writing").
 * - `GET /search.json`, `/isbn/{isbn}.json`, `/works/{id}.json` (Open Library).
 * - `GET /w/rest.php/v1/search/title`, `/api/rest_v1/page/summary/{key}` (Wikipedia).
 * - `GET /__health` for Playwright's readiness check.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  geminiResponse,
  olEdition,
  olSearch,
  olWork,
  TALE_PROMPT_START,
  wikiSearch,
  wikiSummary,
} from "./catalog.ts";

export const FAKE_UPSTREAM_PORT = 9100;

interface StoredEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  receivedAt: string;
}

const emails: StoredEmail[] = [];

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${FAKE_UPSTREAM_PORT}`);
  try {
    if (req.method === "GET" && url.pathname === "/__health")
      return json(res, 200, { status: "ok" });
    if (req.method === "POST" && url.pathname === "/emails") {
      if (!req.headers.authorization?.startsWith("Bearer "))
        return json(res, 401, { message: "Missing API key" });
      const body = JSON.parse(await readBody(req)) as Partial<StoredEmail>;
      if (!body.to || !body.subject || !body.html || !body.text)
        return json(res, 422, { message: "Invalid email" });
      emails.push({
        to: String(body.to),
        subject: body.subject,
        html: body.html,
        text: body.text,
        receivedAt: new Date().toISOString(),
      });
      return json(res, 200, { id: crypto.randomUUID() });
    }
    if (req.method === "GET" && url.pathname === "/__emails") {
      const to = url.searchParams.get("to")?.toLowerCase();
      return json(
        res,
        200,
        emails.filter((email) => !to || email.to.toLowerCase() === to),
      );
    }
    if (req.method === "POST" && /^\/v1beta\/models\/[^/]+:generateContent$/.test(url.pathname)) {
      if (!req.headers["x-goog-api-key"]) return json(res, 403, { message: "Missing API key" });
      const prompt = await readBody(req);
      if (prompt.includes(TALE_PROMPT_START)) await new Promise((done) => setTimeout(done, 2_000));
      return json(res, 200, geminiResponse(prompt));
    }
    if (req.method === "GET" && url.pathname === "/search.json")
      return json(res, 200, olSearch(url.searchParams));
    const isbn = /^\/isbn\/(\d{13})\.json$/.exec(url.pathname)?.[1];
    if (req.method === "GET" && isbn) {
      const edition = olEdition(isbn);
      return edition ? json(res, 200, edition) : json(res, 404, { error: "notfound" });
    }
    if (req.method === "GET" && /^\/works\/OL\d+W\.json$/.test(url.pathname)) {
      const work = olWork(url.pathname.replace(/\.json$/, ""));
      return work ? json(res, 200, work) : json(res, 404, { error: "notfound" });
    }
    if (req.method === "GET" && url.pathname === "/w/rest.php/v1/search/title")
      return json(res, 200, wikiSearch(url.searchParams));
    const wikiKey = /^\/api\/rest_v1\/page\/summary\/(.+)$/.exec(url.pathname)?.[1];
    if (req.method === "GET" && wikiKey) {
      const summary = wikiSummary(decodeURIComponent(wikiKey));
      return summary ? json(res, 200, summary) : json(res, 404, { type: "not_found" });
    }
    return json(res, 404, { message: "Not found" });
  } catch {
    return json(res, 400, { message: "Bad request" });
  }
});

server.listen(FAKE_UPSTREAM_PORT, () => {
  console.log(`fake upstream listening on http://localhost:${FAKE_UPSTREAM_PORT}`);
});

/**
 * Fake upstream for end-to-end tests (SPEC.md §8.1), port 9100. M2 serves the
 * Resend stand-in; later milestones add Gemini, Open Library and Wikipedia.
 * - `POST /emails` (Resend API shape) stores the message.
 * - `GET /__emails?to=` returns stored messages for an address, newest last.
 * - `GET /__health` for Playwright's readiness check.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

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
    return json(res, 404, { message: "Not found" });
  } catch {
    return json(res, 400, { message: "Bad request" });
  }
});

server.listen(FAKE_UPSTREAM_PORT, () => {
  console.log(`fake upstream listening on http://localhost:${FAKE_UPSTREAM_PORT}`);
});

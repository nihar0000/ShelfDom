/**
 * Lighthouse CI for PERF-02 (SPEC.md §7.3, §8.5): mobile, simulated throttling,
 * on `/`, `/explore`, a book page and `/library` signed in. Starts the fake
 * upstream and `vite preview` (as the E2E suite does), signs a member in
 * through the email link and adds a book, then runs `lhci collect` for the
 * public pages, again with the member's session cookie for `/library`, and
 * `lhci assert` against `lighthouserc.json`. Run after `pnpm build`:
 * `pnpm lhci`.
 *
 * Lighthouse measures through a local proxy that Brotli-compresses text, as
 * Cloudflare does in production: `vite preview` sends files uncompressed, which
 * the simulated mobile network would charge at several times their real size.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { brotliCompressSync } from "node:zlib";
import { E2E_ISBN } from "../tests/e2e/fake-upstream/catalog.ts";

const ORIGIN = "http://localhost:4173";
/** What Lighthouse loads: the preview behind the compressing proxy. */
const MEASURED = "http://localhost:4174";
const UPSTREAM = "http://localhost:9100";
const HEADERS = {
  Origin: ORIGIN,
  "CF-Connecting-IP": "10.250.0.1",
  "Content-Type": "application/json",
};
const LHCI = createRequire(import.meta.url).resolve("@lhci/cli/src/cli.js");

function start(command: string): ChildProcess {
  return spawn(command, { shell: true, stdio: "inherit", detached: process.platform !== "win32" });
}

function stop(child: ChildProcess) {
  if (child.pid === undefined) return;
  // The shell's children (tsx, vite, workerd) go too.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else if (child.exitCode === null) process.kill(-child.pid, "SIGTERM");
}

async function waitFor(url: string) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${url} did not come up within 2 minutes`);
}

async function api(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const res = await fetch(`${ORIGIN}/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: { ...HEADERS, ...(init.cookie ? { Cookie: init.cookie } : {}) },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!res.ok)
    throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${await res.text()}`);
  return res;
}

/** A signed-in, onboarded member with one book; returns the session cookie and the book's work ID. */
async function seedMember(): Promise<{ cookie: string; workId: string }> {
  const email = `lhci-${Date.now()}@example.com`;
  await api("/auth/magic-link", {
    method: "POST",
    body: { email, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  let token: string | undefined;
  for (let attempt = 0; attempt < 30 && !token; attempt++) {
    const emails = (await (
      await fetch(`${UPSTREAM}/__emails?to=${encodeURIComponent(email)}`)
    ).json()) as {
      text: string;
    }[];
    token = emails.at(-1)?.text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
    if (!token) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!token) throw new Error("the sign-in email never arrived");
  const verified = await api("/auth/magic-link/verify", { method: "POST", body: { token } });
  const cookie = verified.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

  const config = (await (await api("/config")).json()) as {
    legal: { termsVersion: string; privacyVersion: string };
  };
  await api("/me/onboarding", {
    method: "POST",
    cookie,
    body: {
      displayName: "Lighthouse Reader",
      handle: `lh_${Date.now().toString(36).slice(-8)}`,
      postalCode: "M5V 2T6",
      ageAttested: true,
      acceptTerms: true,
      termsVersion: config.legal.termsVersion,
      privacyVersion: config.legal.privacyVersion,
    },
  });
  const book = (await (await api(`/books/isbn/${E2E_ISBN}`, { cookie })).json()) as {
    work: { id: string };
  };
  await api("/library", {
    method: "POST",
    cookie,
    body: {
      workId: book.work.id,
      addedVia: "barcode",
      visibility: "for_sale",
      condition: "very_good",
      askingPriceCents: 1250,
    },
  });
  return { cookie, workId: book.work.id };
}

/** Headers about one connection, never forwarded (and `fetch` refuses some of them). */
const HOP_BY_HOP = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "accept-encoding",
]);
const COMPRESSIBLE = /^(text\/|application\/(javascript|json|manifest\+json|xml)|image\/svg)/;

/** Forwards to the preview and Brotli-compresses text responses, like Cloudflare's edge. */
function compressingProxy(): Promise<Server> {
  const server = createServer(async (req, res) => {
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === "string" && !HOP_BY_HOP.has(name)) headers.set(name, value);
      }
      const upstreamRes = await fetch(`${ORIGIN}${req.url ?? "/"}`, {
        headers,
        redirect: "manual",
      });
      const body = Buffer.from(await upstreamRes.arrayBuffer());
      const out = new Headers(upstreamRes.headers);
      // The body is re-sent whole: drop how the preview framed or encoded it.
      for (const name of [...HOP_BY_HOP, "content-length", "content-encoding"]) out.delete(name);
      const compress = COMPRESSIBLE.test(out.get("content-type") ?? "") && body.length > 1024;
      if (compress) out.set("content-encoding", "br");
      const cookies = upstreamRes.headers.getSetCookie();
      res.writeHead(upstreamRes.status, {
        ...Object.fromEntries([...out].filter(([name]) => name !== "set-cookie")),
        ...(cookies.length > 0 ? { "set-cookie": cookies } : {}),
      });
      res.end(compress ? brotliCompressSync(body) : body);
    } catch (error) {
      res.writeHead(502).end(String(error));
    }
  });
  return new Promise((resolve) => server.listen(4174, () => resolve(server)));
}

/** Async on purpose: the compressing proxy runs in this process and must keep answering. */
function lhci(args: string[]): Promise<void> {
  const child = spawn(process.execPath, [LHCI, ...args], { stdio: "inherit" });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`lhci ${args[0]} failed`)),
    );
  });
}

const upstream = start("tsx tests/e2e/fake-upstream/server.ts");
const preview = start("tsx tests/e2e/prepare-preview.ts && pnpm preview");
let failed = false;
let proxy: Server | undefined;
try {
  await waitFor(`${UPSTREAM}/__health`);
  await waitFor(`${ORIGIN}/api/health`);
  const { cookie, workId } = await seedMember();
  // The canonical book URL (`/b/:id` answers with a 301 to it).
  const bookPath = (await fetch(`${ORIGIN}/b/${workId}`, { redirect: "manual" })).headers.get(
    "Location",
  );
  if (!bookPath) throw new Error("no canonical book URL");
  proxy = await compressingProxy();
  // Visitors see the public pages; the library is measured as the signed-in member.
  await lhci([
    "collect",
    `--url=${MEASURED}/`,
    `--url=${MEASURED}/explore`,
    `--url=${MEASURED}${bookPath}`,
  ]);
  await lhci([
    "collect",
    "--additive",
    `--url=${MEASURED}/library`,
    `--settings.extraHeaders=${JSON.stringify({ Cookie: cookie })}`,
  ]);
  await lhci(["assert"]);
  await lhci(["upload"]);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  failed = true;
} finally {
  proxy?.close();
  stop(preview);
  stop(upstream);
}
process.exit(failed ? 1 : 0);

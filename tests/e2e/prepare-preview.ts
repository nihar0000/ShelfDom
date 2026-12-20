/**
 * Prepares `vite preview` for end-to-end tests (SPEC.md §8.1): points the built
 * Worker's upstreams at the fake upstream server through a preview-only
 * `dist/shelfdom/.dev.vars` (never deployed), and applies the D1 migrations to
 * the local database. Run after `pnpm build`.
 */
import { execSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const workerDir = fileURLToPath(new URL("../../dist/shelfdom/", import.meta.url));
if (!existsSync(`${workerDir}wrangler.json`)) {
  console.error("No build found in dist/shelfdom. Run `pnpm build` first.");
  process.exit(1);
}

const E2E_VARS: Record<string, string> = {
  // `vite preview` serves on 4173 (wrangler vars default to the 5173 dev server).
  APP_ORIGIN: "http://localhost:4173",
  APP_DOMAIN: "localhost:4173",
  RESEND_BASE_URL: "http://localhost:9100",
  RESEND_API_KEY: "re_e2e_test_key",
  // Cloudflare's documented always-pass Turnstile test secret.
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  LOG_HASH_SALT: "e2e-log-hash-salt",
  // M3: Gemini and Open Library stand-ins (tests/e2e/fake-upstream/catalog.ts).
  GEMINI_BASE_URL: "http://localhost:9100",
  GEMINI_API_KEY: "e2e-gemini-key",
  OPEN_LIBRARY_BASE_URL: "http://localhost:9100",
  // M5: Wikipedia stand-in for Tales. Admins per browser project: E2E-08's, and one per
  // theme for the E2E-11 sweep (separate addresses keep each under the sign-in email limit).
  WIKIPEDIA_BASE_URL: "http://localhost:9100",
  ADMIN_EMAILS: ["chromium", "firefox", "webkit"]
    .flatMap((browser) =>
      ["", "-light", "-dark"].map((suffix) => `e2e-admin-${browser}${suffix}@example.com`),
    )
    .join(","),
};

writeFileSync(
  `${workerDir}.dev.vars`,
  `${Object.entries(E2E_VARS)
    .map(([key, value]) => `${key}='${value}'`)
    .join("\n")}\n`,
);
execSync("pnpm exec wrangler d1 migrations apply DB --local", { stdio: "inherit" });
// Each run sends real (fake-delivered) sign-in emails; reset the local daily email cap
// (§6.7, 95 a day) and AI budget (§6.11.8, 200 a day) so repeated runs on one day don't
// hit EMAIL_UNAVAILABLE or AI_BUDGET_EXHAUSTED. Local database only.
// Tales are cleared too, so E2E-07 sees each Tale written afresh.
execSync(
  `pnpm exec wrangler d1 execute DB --local --command "DELETE FROM daily_counters WHERE key IN ('emails_sent', 'ai_requests', 'ai_scan', 'ai_tale'); DELETE FROM tales"`,
  { stdio: "inherit" },
);
console.log("Preview prepared for end-to-end tests.");

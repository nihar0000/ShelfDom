/**
 * API integration tests inside workerd with Miniflare D1 (SPEC.md §8.1).
 * Migrations are read here (Node) and applied per test file by the setup file.
 * Secrets get test values; outbound HTTP is stubbed with `vi.spyOn(fetch)`.
 */
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./src/worker/index.ts",
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
          GOOGLE_CLIENT_SECRET: "test-google-secret",
          RESEND_API_KEY: "re_test_key",
          // Pinned so a local .dev.vars override (e.g. the fake email server) can't leak into tests.
          RESEND_BASE_URL: "https://api.resend.com",
          TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
          LOG_HASH_SALT: "test-log-hash-salt",
          GEMINI_API_KEY: "test-gemini-key",
          UNSUBSCRIBE_SIGNING_KEY: "test-unsubscribe-signing-key",
          GEMINI_BASE_URL: "https://generativelanguage.googleapis.com",
          GEMINI_DAILY_REQUEST_BUDGET: "200",
          OPEN_LIBRARY_BASE_URL: "https://openlibrary.org",
          COVERS_BASE_URL: "https://covers.openlibrary.org",
        },
      },
    })),
  ],
  define: { __APP_VERSION__: JSON.stringify("0.0.0-test") },
  test: {
    name: "integration",
    include: ["tests/integration/**/*.test.ts"],
    setupFiles: ["./tests/integration/setup.ts"],
  },
});

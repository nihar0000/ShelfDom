/**
 * API integration tests inside workerd with Miniflare D1 (SPEC.md §8.1).
 * Migrations are applied per test file from M2 on.
 */
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/worker/index.ts",
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
  define: { __APP_VERSION__: JSON.stringify("0.0.0-test") },
  test: {
    name: "integration",
    include: ["tests/integration/**/*.test.ts"],
  },
});

/**
 * Unit (Node) and component (jsdom) tests with coverage thresholds
 * (SPEC.md §8.1): src/shared >= 90% lines, src/worker >= 80%, src/web >= 70%.
 * Worker integration tests run in workerd (vitest.workers.config.ts) and again
 * here under Node with test doubles, for coverage.
 */

import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify("0.0.0-test"),
    __SITE__: JSON.stringify({
      appDomain: "localhost:5173",
      mailingAddress: "PO Box 0000, Toronto, ON  A1A 1A1",
      termsVersion: "2026-12-01",
      privacyVersion: "2026-12-01",
    }),
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", environment: "node", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        // The workerd integration suite again under Node, so worker code counts
        // toward v8 coverage. Test doubles: tests/node-runtime/.
        extends: true,
        resolve: {
          alias: {
            "cloudflare:workers": fileURLToPath(
              new URL("./tests/node-runtime/cloudflare-workers.ts", import.meta.url),
            ),
            "cloudflare:test": fileURLToPath(
              new URL("./tests/node-runtime/cloudflare-test.ts", import.meta.url),
            ),
          },
        },
        test: {
          name: "integration-node",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          // HTMLRewriter and the Cache API exist only in workerd; these run in the workers suite.
          exclude: ["tests/integration/seo.test.ts", "tests/integration/headers.test.ts"],
          setupFiles: ["tests/integration/setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "components",
          environment: "jsdom",
          // Full-route renders with lazy chunks can pass 5 s when every project runs in parallel.
          testTimeout: 15_000,
          include: ["tests/components/**/*.test.tsx"],
          setupFiles: ["tests/components/setup.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/shared/**/*.ts", "src/worker/**/*.ts", "src/web/**/*.{ts,tsx}"],
      exclude: [
        "src/web/main.tsx",
        // Service worker scope; exercised by the Chromium E2E PWA test (public-pages.spec.ts).
        "src/web/sw.ts",
        // Worker entry wiring only; covered by the workerd integration suite.
        "src/worker/index.ts",
        "**/*.d.ts",
      ],
      reporter: ["text-summary", "text", "html"],
      thresholds: {
        "src/shared/**": { lines: 90 },
        "src/worker/**": { lines: 80 },
        "src/web/**": { lines: 70 },
      },
    },
  },
});

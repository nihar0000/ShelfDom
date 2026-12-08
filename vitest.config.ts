/**
 * Unit (Node) and component (jsdom) tests with coverage thresholds
 * (SPEC.md §8.1): src/shared >= 90% lines, src/worker >= 80%, src/web >= 70%.
 * Worker integration tests run separately in workerd: vitest.workers.config.ts.
 */
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify("0.0.0-test") },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", environment: "node", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "components",
          environment: "jsdom",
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

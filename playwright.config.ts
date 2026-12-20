/**
 * End-to-end tests (SPEC.md §8.1): Chromium (desktop), WebKit (iPhone 13) and
 * Firefox (desktop) against the production build served by `vite preview`,
 * which runs the Worker and static assets in workerd with `_headers` applied.
 * Run `pnpm build` first (CI does this in the build job). A fake upstream on
 * port 9100 stands in for Resend; `prepare-preview.ts` points the preview at it.
 */
import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // One local workerd serves every worker; past 4 in parallel, WebKit journeys time out.
  ...(process.env.CI ? {} : { workers: 4 }),
  // One local workerd and SQLite file serve all three browsers in parallel; API
  // reads can queue behind sign-in writes for a few seconds.
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    // The service worker precaches the shell in every new context; journeys don't
    // need it. The PWA test in public-pages.spec.ts allows it.
    serviceWorkers: "block",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit-iphone", use: { ...devices["iPhone 13"] } },
  ],
  webServer: [
    {
      // Stand-ins for Resend (and later Gemini, Open Library, Wikipedia), §8.1.
      command: "tsx tests/e2e/fake-upstream/server.ts",
      url: "http://localhost:9100/__health",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: "tsx tests/e2e/prepare-preview.ts && pnpm preview",
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});

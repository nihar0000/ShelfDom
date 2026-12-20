/**
 * §6.5 security headers on every kind of response the Worker itself serves
 * (static files get the same values from `dist/client/_headers`, written by
 * `scripts/prerender.tsx` from the same function). The value set itself is
 * unit-tested in tests/unit/security-headers.test.ts.
 */
import { describe, expect, it } from "vitest";
import { seedWork } from "./catalog-fakes.ts";
import { testApp, testClock } from "./helpers.ts";

const TEMPLATE = `<!doctype html><html><head><title>Shelfdom</title></head>
<body><div id="root" data-prerendered="/"></div></body></html>`;
const ASSETS = {
  fetch: async () =>
    new Response(TEMPLATE, { headers: { "Content-Type": "text/html", ETag: '"t"' } }),
} as unknown as Fetcher;

const call = testApp(testClock(), { ASSETS });

const SHARED = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy":
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  "cross-origin-opener-policy": "same-origin",
  "x-frame-options": "DENY",
};

function expectSecurityHeaders(res: Response, api: boolean) {
  for (const [name, value] of Object.entries(SHARED))
    expect(res.headers.get(name), name).toBe(value);
  const csp = res.headers.get("content-security-policy") ?? "";
  expect(csp).toMatch(/^default-src 'self'; script-src 'self' /);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(res.headers.get("cross-origin-resource-policy")).toBe(api ? "same-origin" : null);
}

describe("§6.5 headers on every Worker response", () => {
  it("§6.5 API success, client error and CSRF rejection carry the API set", async () => {
    expectSecurityHeaders(await call("/api/v1/health"), true);
    expectSecurityHeaders(await call("/api/v1/no-such-route"), true);
    const csrf = await call("/api/v1/auth/logout", {
      method: "POST",
      origin: "https://evil.example",
    });
    expect(csrf.status).toBe(403);
    expectSecurityHeaders(csrf, true);
  });

  it("§6.5 SEO pages, redirects, 404 pages and sitemaps carry the page set", async () => {
    const workId = await seedWork("Header Check", "Ada Lane");
    const redirect = await call(`/b/${workId}`);
    expect(redirect.status).toBe(301);
    expectSecurityHeaders(redirect, false);
    const book = await call(`/b/${workId}/header-check`);
    expect(book.status).toBe(200);
    expectSecurityHeaders(book, false);
    const missing = await call("/u/nobody-here");
    expect(missing.status).toBe(404);
    expectSecurityHeaders(missing, false);
    expectSecurityHeaders(await call("/sitemap.xml"), false);
    expectSecurityHeaders(await call("/explore"), false);
  });

  it("§6.5 affiliate redirects carry the headers too", async () => {
    const res = await call("/go/unknown-shop/OL1W");
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});

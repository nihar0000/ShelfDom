/**
 * Worker integration tests inside workerd with a real Miniflare D1 binding
 * (SPEC.md §8.1). M1 scope: health, config, error format, headers.
 */
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { EXPECTED_CSP_LOCAL } from "../fixtures/headers.ts";

const ORIGIN = "http://localhost:5173";

const EXPECTED_HEADERS: Record<string, string> = {
  "content-security-policy": EXPECTED_CSP_LOCAL,
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy":
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
};

const call = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`${ORIGIN}${path}`, init));

describe("§4.7.2 GET /api/health (workerd + local D1)", () => {
  it("§4.7.2 returns 200 with checks.db ok against D1", async () => {
    const res = await call("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ status: "ok", version: "0.0.0-test", checks: { db: "ok" } });
    expect(typeof body.time).toBe("string");
  });

  it("§6.5 carries exactly the security headers", async () => {
    const res = await call("/api/health");
    for (const [name, value] of Object.entries(EXPECTED_HEADERS)) {
      expect(res.headers.get(name), name).toBe(value);
    }
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("§4.6 error format (workerd)", () => {
  it("§4.6 unknown API routes return 404 NOT_FOUND with X-Request-Id", async () => {
    const res = await call("/api/v1/unknown");
    expect(res.status).toBe(404);
    const requestId = res.headers.get("x-request-id");
    expect(requestId).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(await res.json()).toEqual({
      error: { code: "NOT_FOUND", message: "We couldn't find that.", requestId },
    });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("§4.7.2 GET /api/v1/config (workerd)", () => {
  it("§4.7.2 returns the public configuration from wrangler vars", async () => {
    const res = await call("/api/v1/config");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      turnstileSiteKey: "1x00000000000000000000AA",
      quebecSignupsEnabled: false,
      limits: { scansPerDay: 5, wantedMax: 50, priceMaxCents: 100000 },
    });
  });
});

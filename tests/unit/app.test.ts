import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/worker/app.ts";
import type { AppEnv } from "../../src/worker/env.ts";
import { AppError } from "../../src/worker/lib/app-error.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { errorHandler, notFoundHandler } from "../../src/worker/middleware/error-handler.ts";
import { configLoader, requestContext } from "../../src/worker/middleware/request-context.ts";
import { securityHeaders } from "../../src/worker/middleware/security-headers.ts";
import { fakeDb, testBindings } from "../fixtures/env.ts";
import { EXPECTED_CSP_LOCAL } from "../fixtures/headers.ts";

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);

function setup() {
  const lines: Array<Record<string, unknown>> = [];
  const logger = createLogger(
    {},
    { sink: (_level, line) => lines.push(JSON.parse(line)), now: () => NOW },
  );
  return { app: createApp({ clock: () => NOW, logger }), lines };
}

/** A tiny app with the same middleware stack and routes that throw, for error paths. */
function throwingApp() {
  const lines: Array<Record<string, unknown>> = [];
  const logger = createLogger({}, { sink: (_level, line) => lines.push(JSON.parse(line)) });
  const app = new Hono<AppEnv>();
  app.use(requestContext({ logger }));
  app.use(securityHeaders());
  app.use(configLoader());
  app.get("/app-error", () => {
    throw new AppError("COPY_RESERVED", undefined, { copyId: "cpy_1" });
  });
  app.get("/upstream", () => {
    throw new AppError("UPSTREAM_FAILED");
  });
  app.get("/http/:status", (c) => {
    throw new HTTPException(Number(c.req.param("status")) as 400);
  });
  app.get("/crash", () => {
    throw new Error("secret stack detail");
  });
  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return { app, lines };
}

describe("§4.7.2 GET /api/health", () => {
  it("§4.7.2 returns 200 with version, time and checks.db ok", async () => {
    const { app } = setup();
    const res = await app.request("/api/health", {}, testBindings());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ok",
      version: "0.0.0-test",
      time: "2026-12-06T12:00:00.000Z",
      checks: { db: "ok" },
    });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("§4.7.2 returns 503 with checks.db fail when D1 errors or returns nothing", async () => {
    for (const selectOne of ["throw", null] as const) {
      const { app } = setup();
      const res = await app.request("/api/health", {}, testBindings({ DB: fakeDb({ selectOne }) }));
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ status: "fail", checks: { db: "fail" } });
    }
  });
});

describe("§4.7.2 GET /api/v1/config", () => {
  it("§4.7.2 returns the public configuration, publicly cacheable", async () => {
    const { app } = setup();
    const res = await app.request("/api/v1/config", {}, testBindings());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      turnstileSiteKey: "1x00000000000000000000AA",
      vapidPublicKey: null,
      affiliateEnabled: false,
      quebecSignupsEnabled: false,
      legal: { termsVersion: "2026-12-01", privacyVersion: "2026-12-01" },
      limits: { scansPerDay: 5, wantedMax: 50, priceMaxCents: 100_000 },
    });
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
  });
});

describe("§4.6 conventions on every Worker response", () => {
  it("§4.6 unknown API routes return 404 in the error format with X-Request-Id", async () => {
    const { app } = setup();
    const res = await app.request("/api/v1/does-not-exist", {}, testBindings());
    expect(res.status).toBe(404);
    const requestId = res.headers.get("X-Request-Id");
    expect(requestId).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(await res.json()).toEqual({
      error: { code: "NOT_FOUND", message: "We couldn't find that.", requestId },
    });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("§6.5 every response carries the API security headers", async () => {
    const { app } = setup();
    const res = await app.request("/api/health", {}, testBindings());
    expect(res.headers.get("Content-Security-Policy")).toBe(EXPECTED_CSP_LOCAL);
    expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
  });

  it("§6.5 staging and production origins get the full policy", async () => {
    const { app } = setup();
    const res = await app.request(
      "/api/health",
      {},
      testBindings({
        APP_ENV: "staging",
        APP_ORIGIN: "https://shelfdom-staging.example.workers.dev",
      }),
    );
    expect(res.headers.get("Content-Security-Policy")).toContain("upgrade-insecure-requests");
  });

  it("§6.7 preflight requests get 204 with no CORS headers", async () => {
    const { app } = setup();
    const res = await app.request(
      "/api/v1/config",
      { method: "OPTIONS", headers: { Origin: "https://evil.example" } },
      testBindings(),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("§7.5 logs one request line with the route pattern and no personal data", async () => {
    const { app, lines } = setup();
    await app.request(
      "/api/health?email=a@b.c",
      { headers: { Cookie: "sd_session=x" } },
      testBindings(),
    );
    const requestLines = lines.filter((line) => line.msg === "request");
    expect(requestLines).toHaveLength(1);
    expect(requestLines[0]).toMatchObject({
      level: "info",
      method: "GET",
      route: "/api/health",
      status: 200,
      durationMs: 0,
      userHash: null,
      colo: null,
    });
    expect(JSON.stringify(lines)).not.toContain("a@b.c");
    expect(JSON.stringify(lines)).not.toContain("sd_session");
  });

  it("§6.8 invalid configuration fails closed with 500 CONFIG_INVALID", async () => {
    const { app, lines } = setup();
    const res = await app.request("/api/health", {}, testBindings({ APP_ENV: "qa" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: { code: "CONFIG_INVALID" } });
    expect(res.headers.get("X-Request-Id")).toMatch(/^req_/);
    expect(lines.find((line) => line.msg === "request")).toMatchObject({
      status: 500,
      errorCode: "CONFIG_INVALID",
    });
  });
});

describe("§3.8 error handling", () => {
  it("§3.8 AppError maps to its status with details", async () => {
    const { app, lines } = throwingApp();
    const res = await app.request("/app-error", {}, testBindings());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: {
        code: "COPY_RESERVED",
        message: "This book is in an active trade.",
        details: { copyId: "cpy_1" },
      },
    });
    expect(lines.some((line) => line.level === "error")).toBe(false);
  });

  it("§3.8 server-side AppErrors are logged at error level", async () => {
    const { app, lines } = throwingApp();
    const res = await app.request("/upstream", {}, testBindings());
    expect(res.status).toBe(502);
    expect(lines.find((line) => line.msg === "app_error")).toMatchObject({
      code: "UPSTREAM_FAILED",
    });
  });

  it("§3.8 framework HTTP errors map to §13.7 codes", async () => {
    const cases: Array<[number, string]> = [
      [400, "VALIDATION_FAILED"],
      [401, "UNAUTHENTICATED"],
      [403, "FORBIDDEN"],
      [404, "NOT_FOUND"],
      [413, "PAYLOAD_TOO_LARGE"],
      [415, "UNSUPPORTED_MEDIA_TYPE"],
      [429, "RATE_LIMITED"],
      [503, "SERVICE_UNAVAILABLE"],
      [418, "INTERNAL"],
    ];
    for (const [status, code] of cases) {
      const { app } = throwingApp();
      const res = await app.request(`/http/${status}`, {}, testBindings());
      expect(await res.json()).toMatchObject({ error: { code } });
    }
  });

  it("§3.8 unknown errors become 500 INTERNAL without leaking the stack", async () => {
    const { app, lines } = throwingApp();
    const res = await app.request("/crash", {}, testBindings());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("secret stack detail");
    expect(JSON.parse(text)).toMatchObject({
      error: { code: "INTERNAL", message: "Something went wrong on our side. Please try again." },
    });
    const logged = lines.find((line) => line.msg === "unhandled_error") as {
      error: { message: string };
    };
    expect(logged.error.message).toBe("secret stack detail");
  });
});

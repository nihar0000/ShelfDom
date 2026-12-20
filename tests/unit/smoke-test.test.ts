/** §8.6 post-deploy smoke tests pass a healthy release and name what a broken one lacks. */
import { describe, expect, it } from "vitest";
import { smokeTest } from "../../scripts/smoke-test.ts";
import { buildSecurityHeaders } from "../../src/worker/middleware/security-headers.ts";

const ORIGIN = "https://shelfdom.example";
const CONFIG = {
  turnstileSiteKey: "0x4AAA",
  vapidPublicKey: null,
  affiliateEnabled: false,
  quebecSignupsEnabled: false,
  legal: { termsVersion: "2026-12-01", privacyVersion: "2026-12-01" },
  limits: { scansPerDay: 10, wantedMax: 50, priceMaxCents: 100000 },
};

function site(overrides: Record<string, () => Response> = {}) {
  const routes: Record<string, () => Response> = {
    "/api/health": () => Response.json({ status: "ok" }),
    "/": () =>
      new Response("<!doctype html>", { headers: buildSecurityHeaders({ appOrigin: ORIGIN }) }),
    "/api/v1/config": () => Response.json(CONFIG),
    ...overrides,
  };
  return async (url: string) => {
    const route = routes[url.slice(ORIGIN.length)];
    if (!route) throw new Error(`unexpected ${url}`);
    return route();
  };
}

describe("§8.6 smoke tests", () => {
  it("§8.6 a healthy release passes", async () => {
    expect(await smokeTest(ORIGIN, site())).toEqual([]);
  });

  it("§8.6 reports a failing health check, a missing header and an invalid config", async () => {
    const headers = buildSecurityHeaders({ appOrigin: ORIGIN });
    delete headers["X-Frame-Options"];
    const failures = await smokeTest(
      ORIGIN,
      site({
        "/api/health": () => new Response("down", { status: 503 }),
        "/": () => new Response("", { headers }),
        "/api/v1/config": () => Response.json({ ...CONFIG, legal: null }),
      }),
    );
    expect(failures).toEqual([
      "/api/health: status 503",
      "/: missing X-Frame-Options",
      expect.stringMatching(/^\/api\/v1\/config: /),
    ]);
  });

  it("§8.6 a network error is a failure, not a crash", async () => {
    const failures = await smokeTest(ORIGIN, async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(failures).toHaveLength(3);
  });
});

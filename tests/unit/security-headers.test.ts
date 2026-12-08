import { describe, expect, it } from "vitest";
import {
  buildApiSecurityHeaders,
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  isLocalHttpOrigin,
} from "../../src/worker/middleware/security-headers.ts";
import { EXPECTED_CSP, EXPECTED_CSP_LOCAL } from "../fixtures/headers.ts";

describe("§6.5 security headers", () => {
  it("§6.5 produces exactly the specified header set", () => {
    expect(buildSecurityHeaders()).toEqual({
      "Content-Security-Policy": EXPECTED_CSP,
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy":
        "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
      "Cross-Origin-Opener-Policy": "same-origin",
      "X-Frame-Options": "DENY",
    });
  });

  it("§6.5 adds Cross-Origin-Resource-Policy to API responses only", () => {
    expect(buildApiSecurityHeaders()["Cross-Origin-Resource-Policy"]).toBe("same-origin");
    expect(buildSecurityHeaders()).not.toHaveProperty("Cross-Origin-Resource-Policy");
  });

  it("§6.5 allows a non-default covers origin and the Sentry DSN host", () => {
    const csp = buildContentSecurityPolicy({
      coversBaseUrl: "http://localhost:9100/covers",
      sentryDsn: "https://key@o1.ingest.us.sentry.io/2",
    });
    expect(csp).toContain("img-src 'self' data: blob: https://covers.openlibrary.org");
    expect(csp).toMatch(/img-src [^;]* http:\/\/localhost:9100;/);
    expect(csp).toMatch(/connect-src [^;]* https:\/\/o1\.ingest\.us\.sentry\.io;/);
  });

  it("§6.5 omits upgrade-insecure-requests only for http://localhost origins", () => {
    expect(buildContentSecurityPolicy({ appOrigin: "http://localhost:5173" })).toBe(
      EXPECTED_CSP_LOCAL,
    );
    expect(buildContentSecurityPolicy({ appOrigin: "http://127.0.0.1:4173" })).toBe(
      EXPECTED_CSP_LOCAL,
    );
    expect(buildContentSecurityPolicy({ appOrigin: "https://shelfdom.ca" })).toBe(EXPECTED_CSP);
    expect(buildContentSecurityPolicy({ appOrigin: "http://localhost.evil.example" })).toBe(
      EXPECTED_CSP,
    );
    expect(buildContentSecurityPolicy({ appOrigin: "https://localhost" })).toBe(EXPECTED_CSP);
    expect(isLocalHttpOrigin("not a url")).toBe(false);
    expect(isLocalHttpOrigin(null)).toBe(false);
  });

  it("§6.5 ignores the default covers origin and unparseable URLs", () => {
    expect(
      buildContentSecurityPolicy({
        coversBaseUrl: "https://covers.openlibrary.org",
        sentryDsn: "nope",
      }),
    ).toBe(EXPECTED_CSP);
  });
});

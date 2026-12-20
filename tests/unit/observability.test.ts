/** §7.5 error reports leave without bodies, cookies, query strings, auth headers or user identity. */
import { describe, expect, it } from "vitest";
import {
  type ScrubbableEvent,
  SENTRY_BASE_OPTIONS,
  scrubEvent,
  stripQuery,
} from "../../src/shared/observability.ts";
import type { Bindings } from "../../src/worker/env.ts";
import { sentryOptions } from "../../src/worker/lib/sentry.ts";

describe("§7.5 Sentry scrubbing", () => {
  it("§7.5 strips request bodies, cookies, query strings, sensitive headers and the user", () => {
    const event: ScrubbableEvent = {
      request: {
        url: "https://shelfdom.ca/api/v1/auth/magic?token=secret#frag",
        data: { email: "a@example.com" },
        cookies: { __Host_session: "abc" },
        query_string: "token=secret",
        headers: {
          Cookie: "s=1",
          Authorization: "Bearer x",
          "User-Agent": "UA",
          "CF-Connecting-IP": "1.2.3.4",
        },
      },
      user: { email: "a@example.com", ip_address: "1.2.3.4" },
      breadcrumbs: [{ data: { url: "/explore?fsa=M5V", method: "GET" } }, {}],
    };
    const scrubbed = scrubEvent(event);
    expect(scrubbed.request).toEqual({
      url: "https://shelfdom.ca/api/v1/auth/magic",
      headers: { "User-Agent": "UA" },
    });
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.breadcrumbs?.[0]?.data).toEqual({ url: "/explore", method: "GET" });
    expect(JSON.stringify(scrubbed)).not.toMatch(/secret|a@example\.com|M5V|1\.2\.3\.4/);
  });

  it("§7.5 stripQuery keeps paths without a query intact", () => {
    expect(stripQuery("/b/OL1W/dune")).toBe("/b/OL1W/dune");
    expect(stripQuery("/l/cpy_1?ref=x")).toBe("/l/cpy_1");
  });

  it("§7.5 the SDK collects no personal data and samples 100% of errors, 5% of traces", () => {
    expect(SENTRY_BASE_OPTIONS).toMatchObject({
      sampleRate: 1,
      tracesSampleRate: 0.05,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
    });
  });

  it("§7.5 the Worker SDK is off without SENTRY_DSN and tagged with environment when on", () => {
    expect(sentryOptions({ SENTRY_DSN: "", APP_ENV: "staging" } as Bindings)).toBeUndefined();
    const options = sentryOptions({
      SENTRY_DSN: "https://k@o1.ingest.sentry.io/1",
      APP_ENV: "staging",
    } as Bindings);
    expect(options).toMatchObject({
      dsn: "https://k@o1.ingest.sentry.io/1",
      environment: "staging",
    });
  });
});

import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/worker/env.ts";
import { AppError } from "../../src/worker/lib/app-error.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { testBindings } from "../fixtures/env.ts";

describe("§6.8 environment validation", () => {
  it("§6.8 parses the local configuration into typed values", () => {
    const config = loadConfig(testBindings());
    expect(config.APP_ENV).toBe("development");
    expect(config.SCAN_DAILY_LIMIT_PER_USER).toBe(5);
    expect(config.QUEBEC_SIGNUPS_ENABLED).toBe(false);
    expect(config.VAPID_PUBLIC_KEY).toBeNull();
    expect(config.SENTRY_DSN).toBeNull();
    expect(config.ADMIN_EMAILS).toEqual(["founder@example.com"]);
  });

  it("§6.8 normalizes URLs and admin lists", () => {
    const config = loadConfig(
      testBindings({
        GEMINI_BASE_URL: "http://localhost:9100/",
        ADMIN_EMAILS: " A@Example.com , b@example.com,",
        AFFILIATE_ENABLED: "true",
      }),
    );
    expect(config.GEMINI_BASE_URL).toBe("http://localhost:9100");
    expect(config.ADMIN_EMAILS).toEqual(["a@example.com", "b@example.com"]);
    expect(config.AFFILIATE_ENABLED).toBe(true);
  });

  it("§6.8 caches the parsed config per bindings object", () => {
    const env = testBindings();
    expect(loadConfig(env)).toBe(loadConfig(env));
  });

  it("§6.8 fails closed with CONFIG_INVALID and logs only key names", () => {
    const lines: string[] = [];
    const logger = createLogger({}, { sink: (_level, line) => lines.push(line) });
    const env = testBindings({
      APP_ORIGIN: "https://shelfdom-staging.<account>.workers.dev",
      QUEBEC_SIGNUPS_ENABLED: "yes",
    });
    expect(() => loadConfig(env, logger)).toThrow(AppError);
    try {
      loadConfig(env);
    } catch (error) {
      expect((error as AppError).code).toBe("CONFIG_INVALID");
      expect((error as AppError).status).toBe(500);
    }
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "{}")).toMatchObject({
      msg: "config_invalid",
      keys: ["APP_ORIGIN", "QUEBEC_SIGNUPS_ENABLED"],
    });
    expect(lines[0]).not.toContain("<account>");
  });
});

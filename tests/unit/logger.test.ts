import { describe, expect, it } from "vitest";
import { createLogger, type LogLevel, redact } from "../../src/worker/lib/logger.ts";

function capture() {
  const lines: Array<{ level: LogLevel; entry: Record<string, unknown> }> = [];
  const logger = createLogger(
    { service: "test" },
    { sink: (level, line) => lines.push({ level, entry: JSON.parse(line) }), now: () => 0 },
  );
  return { logger, lines };
}

describe("§7.5 structured logging", () => {
  it("§7.5 redacts personal data keys at any depth", () => {
    const input = {
      email: "reader@example.com",
      nested: { postalCode: "M1B 2K3", deeper: [{ token: "abc", keep: 1 }] },
      Authorization: "Bearer x",
      cookie: "sd_session=1",
      image: "bytes",
      body: "hello",
      sessionToken: "t",
      userEmail: "x@y.z",
      route: "/api/health",
    };
    expect(redact(input)).toEqual({
      email: "[redacted]",
      nested: { postalCode: "[redacted]", deeper: [{ token: "[redacted]", keep: 1 }] },
      Authorization: "[redacted]",
      cookie: "[redacted]",
      image: "[redacted]",
      body: "[redacted]",
      sessionToken: "[redacted]",
      userEmail: "[redacted]",
      route: "/api/health",
    });
  });

  it("§7.5 serializes errors with their stack and truncates deep structures", () => {
    const error = new Error("boom");
    const result = redact({ error }) as { error: { name: string; message: string; stack: string } };
    expect(result.error.name).toBe("Error");
    expect(result.error.message).toBe("boom");
    expect(result.error.stack).toContain("boom");

    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 12; i++) deep = { next: deep };
    expect(JSON.stringify(redact(deep))).toContain("[truncated]");
  });

  it("§7.5 strips bound query parameters (emails, postal codes) from errors and their causes", () => {
    const cause = new Error("D1_ERROR: no such table: email_tokens");
    const error = new Error(
      'Failed query: select "created_at" from "email_tokens" where "email" = ?\nparams: ada@example.com,1796699469721',
      { cause },
    );
    const serialized = JSON.stringify(redact({ error }));
    expect(serialized).not.toContain("ada@example.com");
    expect(serialized).toContain("params: [redacted]");
    expect(serialized).toContain("no such table: email_tokens");
  });

  it("§7.5 writes one JSON line per call with ts, level, msg and base fields", () => {
    const { logger, lines } = capture();
    logger.info("request", { status: 200, email: "a@b.c" });
    logger.child({ requestId: "req_1" }).error("failed", { code: "INTERNAL" });
    logger.warn("careful");
    logger.debug("detail");
    expect(lines).toEqual([
      {
        level: "info",
        entry: {
          ts: "1970-01-01T00:00:00.000Z",
          level: "info",
          msg: "request",
          service: "test",
          status: 200,
          email: "[redacted]",
        },
      },
      {
        level: "error",
        entry: {
          ts: "1970-01-01T00:00:00.000Z",
          level: "error",
          msg: "failed",
          service: "test",
          requestId: "req_1",
          code: "INTERNAL",
        },
      },
      {
        level: "warn",
        entry: { ts: "1970-01-01T00:00:00.000Z", level: "warn", msg: "careful", service: "test" },
      },
      {
        level: "debug",
        entry: { ts: "1970-01-01T00:00:00.000Z", level: "debug", msg: "detail", service: "test" },
      },
    ]);
  });
});

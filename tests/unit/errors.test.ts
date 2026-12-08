import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  ERROR_MESSAGES_EN,
  errorStatus,
  isErrorCode,
} from "../../src/shared/errors.ts";

describe("§13.7 error codes", () => {
  it("§13.7 defines all 79 codes with an HTTP error status and a message", () => {
    const entries = Object.entries(ERROR_CODES);
    expect(entries).toHaveLength(79);
    for (const [code, definition] of entries) {
      expect(code).toMatch(/^[A-Z][A-Z_]+$/);
      expect(definition.status).toBeGreaterThanOrEqual(400);
      expect(definition.status).toBeLessThan(600);
      expect(definition.message.length).toBeGreaterThan(0);
    }
  });

  it("§4.6 maps the common error codes to the documented statuses", () => {
    expect(errorStatus("VALIDATION_FAILED")).toBe(400);
    expect(errorStatus("UNAUTHENTICATED")).toBe(401);
    expect(errorStatus("CSRF_REJECTED")).toBe(403);
    expect(errorStatus("NOT_FOUND")).toBe(404);
    expect(errorStatus("LISTING_GONE")).toBe(410);
    expect(errorStatus("IDEMPOTENCY_KEY_REUSED")).toBe(422);
    expect(errorStatus("RATE_LIMITED")).toBe(429);
    expect(errorStatus("INTERNAL")).toBe(500);
    expect(errorStatus("UPSTREAM_FAILED")).toBe(502);
    expect(errorStatus("SERVICE_UNAVAILABLE")).toBe(503);
  });

  it("§13.7 keeps placeholders for the client to fill from details", () => {
    expect(ERROR_CODES.HANDLE_COOLDOWN.message).toContain("{date}");
    expect(ERROR_CODES.SCAN_QUOTA_EXCEEDED.message).toContain("{time}");
  });

  it("§13.7 exposes English messages keyed by code", () => {
    expect(ERROR_MESSAGES_EN.INTERNAL).toBe("Something went wrong on our side. Please try again.");
    expect(Object.keys(ERROR_MESSAGES_EN)).toHaveLength(79);
  });

  it("§13.7 isErrorCode recognizes only known codes", () => {
    expect(isErrorCode("NOT_FOUND")).toBe(true);
    expect(isErrorCode("toString")).toBe(false);
    expect(isErrorCode("NOPE")).toBe(false);
    expect(isErrorCode(404)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { AppError, isAppError } from "../../src/worker/lib/app-error.ts";

describe("§3.8 AppError", () => {
  it("§3.8 takes its status and default message from §13.7", () => {
    const error = new AppError("COPY_RESERVED");
    expect(error.status).toBe(409);
    expect(error.message).toBe("This book is in an active trade.");
    expect(error.details).toBeUndefined();
    expect(isAppError(error)).toBe(true);
    expect(isAppError(new Error("x"))).toBe(false);
  });

  it("§3.8 accepts a custom message and structured details", () => {
    const details = [{ path: "amountCents", message: "Too low" }];
    const error = new AppError("VALIDATION_FAILED", "Check the form.", details);
    expect(error.message).toBe("Check the form.");
    expect(error.details).toBe(details);
  });
});

/**
 * Request validation (SPEC.md §6.4): Zod schemas through `@hono/zod-validator`,
 * with failures turned into `400 VALIDATION_FAILED` and field details
 * `[{ path, message }]` (§4.6). A malformed JSON body is a validation failure too.
 */
import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { z } from "zod";
import { AppError } from "./app-error.ts";

export interface FieldError {
  path: string;
  message: string;
}

export function fieldErrors(error: { issues: readonly z.core.$ZodIssue[] }): FieldError[] {
  return error.issues.map((issue) => ({
    path:
      issue.path.map(String).join(".") ||
      (issue.code === "unrecognized_keys" ? issue.keys.join(",") : ""),
    message: issue.message,
  }));
}

export function validate<T extends z.ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      throw new AppError("VALIDATION_FAILED", undefined, fieldErrors(result.error));
    }
  });
}

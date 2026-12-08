/**
 * Application errors (SPEC.md §3.8 rule 3, §13.7).
 * Services throw `AppError`; the error handler turns it into the §4.6 envelope.
 * The HTTP status always comes from the §13.7 table, so a code and its status can
 * never disagree.
 */
import { ERROR_CODES, type ErrorCode, type ErrorStatus } from "../../shared/errors.ts";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: ErrorStatus;
  readonly details: unknown;

  constructor(code: ErrorCode, message?: string, details?: unknown) {
    const definition = ERROR_CODES[code];
    super(message ?? definition.message);
    this.name = "AppError";
    this.code = code;
    this.status = definition.status;
    this.details = details;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

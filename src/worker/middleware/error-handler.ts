/**
 * Error and not-found handling (SPEC.md §3.8 rule 3, §4.6).
 * Known errors map to their §13.7 status; anything else becomes `500 INTERNAL`
 * with the request ID. Stack traces are logged server-side, never returned.
 */
import type { ErrorHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ERROR_CODES, type ErrorBody, type ErrorCode } from "../../shared/errors.ts";
import type { AppContext, AppEnv } from "../env.ts";
import { isAppError } from "../lib/app-error.ts";
import { createLogger } from "../lib/logger.ts";
import { reportError } from "../lib/sentry.ts";

function respond(c: AppContext, code: ErrorCode, message: string, details?: unknown): Response {
  c.set("errorCode", code);
  const body: ErrorBody = {
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      requestId: c.get("requestId") ?? "",
    },
  };
  return c.json(body, ERROR_CODES[code].status as ContentfulStatusCode);
}

/** Map framework-level HTTP errors (for example a malformed body) to §13.7 codes. */
function codeForHttpStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "VALIDATION_FAILED";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 415:
      return "UNSUPPORTED_MEDIA_TYPE";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return "INTERNAL";
  }
}

export const errorHandler: ErrorHandler<AppEnv> = (error, c) => {
  const logger = c.get("logger") ?? createLogger();
  if (isAppError(error)) {
    if (error.status >= 500) {
      logger.error("app_error", { code: error.code, error });
      reportError(error);
    }
    if (error.code === "RATE_LIMITED") {
      const retryAfter = (error.details as { retryAfter?: unknown } | undefined)?.retryAfter;
      c.header("Retry-After", String(typeof retryAfter === "number" ? retryAfter : 60));
    }
    return respond(c, error.code, error.message, error.details);
  }
  if (error instanceof HTTPException) {
    const code = codeForHttpStatus(error.status);
    if (code === "INTERNAL") {
      logger.error("http_exception", { status: error.status, error });
      reportError(error);
    }
    return respond(c, code, ERROR_CODES[code].message);
  }
  logger.error("unhandled_error", { error });
  // Hono catches every error before Sentry's handler wrapper sees it (§7.5).
  reportError(error);
  return respond(c, "INTERNAL", ERROR_CODES.INTERNAL.message);
};

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
  respond(c, "NOT_FOUND", ERROR_CODES.NOT_FOUND.message);

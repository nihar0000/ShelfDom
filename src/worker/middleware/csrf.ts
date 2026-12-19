/**
 * CSRF and body type (SPEC.md §4.6, §6.5). Every request other than GET, HEAD
 * or OPTIONS must carry `Origin` equal to `APP_ORIGIN` (`403 CSRF_REJECTED`), and
 * a request body must be JSON (`415`), except the shelf photo upload. Hono's built-in `csrf()` only checks
 * form-encoded bodies, so JSON requests would pass it; this check covers all.
 */
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** §4.7.8: the shelf photo upload takes JPEG or WebP bytes (the route checks the magic bytes). */
const IMAGE_UPLOAD_PATH = "/api/v1/scans";
/** §4.7.17: RFC 8058 one-click unsubscribe comes from mail providers, form-encoded, without our Origin. */
const ONE_CLICK_UNSUBSCRIBE_PATH = "/api/v1/email/unsubscribe";

export function csrfProtection(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method) || c.req.path === ONE_CLICK_UNSUBSCRIBE_PATH) return next();
    if (c.req.header("Origin") !== c.get("config").APP_ORIGIN) throw new AppError("CSRF_REJECTED");
    const contentType = c.req.header("Content-Type");
    // Judge by the headers (RFC 9110 §6.4.1): some runtimes, such as the Vite dev
    // proxy, hand bodiless POSTs (logout) an empty, non-null body stream.
    const length = Number(c.req.header("Content-Length") ?? "0");
    const hasBody =
      length > 0 || Number.isNaN(length) || c.req.header("Transfer-Encoding") !== undefined;
    const allowed =
      c.req.method === "POST" && c.req.path === IMAGE_UPLOAD_PATH
        ? /^image\/(jpeg|webp)\b/i
        : /^application\/json\b/i;
    if ((hasBody || contentType) && !allowed.test(contentType ?? "")) {
      throw new AppError("UNSUPPORTED_MEDIA_TYPE");
    }
    await next();
  };
}

/**
 * Security headers (SPEC.md §6.5). One function produces the values; the Worker
 * applies them at runtime and `scripts/prerender.tsx` writes them into
 * `dist/client/_headers` at build time, so both always match.
 */
import type { MiddlewareHandler } from "hono";

export interface SecurityHeaderOptions {
  /**
   * The app's origin (APP_ORIGIN). On http://localhost the CSP omits
   * `upgrade-insecure-requests`, which WebKit applies even to localhost (§6.5).
   */
  appOrigin?: string | null;
  /** Origin of COVERS_BASE_URL; added to img-src when not the production default. */
  coversBaseUrl?: string | null;
  /** Sentry DSN; its host is added to connect-src when set. */
  sentryDsn?: string | null;
}

const DEFAULT_COVERS_ORIGIN = "https://covers.openlibrary.org";
const LOCAL_HTTP_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** True for http://localhost and http://127.0.0.1 origins (local dev and E2E). */
export function isLocalHttpOrigin(origin: string | null | undefined): boolean {
  return Boolean(origin && LOCAL_HTTP_ORIGIN.test(originOf(origin) ?? ""));
}

function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function buildContentSecurityPolicy(options: SecurityHeaderOptions = {}): string {
  const img = [
    "'self'",
    "data:",
    "blob:",
    DEFAULT_COVERS_ORIGIN,
    "https://*.archive.org",
    "https://books.google.com",
    "https://books.googleusercontent.com",
    "https://lh3.googleusercontent.com",
  ];
  const coversOrigin = originOf(options.coversBaseUrl);
  if (coversOrigin && coversOrigin !== DEFAULT_COVERS_ORIGIN) img.push(coversOrigin);

  const connect = ["'self'", "https://cloudflareinsights.com", "https://*.sentry.io"];
  const sentryOrigin = originOf(options.sentryDsn);
  if (sentryOrigin && !connect.includes(sentryOrigin)) connect.push(sentryOrigin);

  return [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${img.join(" ")}`,
    "font-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "frame-src https://challenges.cloudflare.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isLocalHttpOrigin(options.appOrigin) ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/** Headers shared by static assets and Worker responses (§6.5 table). */
export function buildSecurityHeaders(options: SecurityHeaderOptions = {}): Record<string, string> {
  return {
    "Content-Security-Policy": buildContentSecurityPolicy(options),
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy":
      "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Frame-Options": "DENY",
  };
}

/** Worker responses add `Cross-Origin-Resource-Policy` (API responses only). */
export function buildApiSecurityHeaders(
  options: SecurityHeaderOptions = {},
): Record<string, string> {
  return { ...buildSecurityHeaders(options), "Cross-Origin-Resource-Policy": "same-origin" };
}

interface HeaderBindings {
  Bindings: { APP_ORIGIN?: string; COVERS_BASE_URL?: string; SENTRY_DSN?: string };
}

/**
 * Applies the §6.5 headers to every Worker response (plus `Cross-Origin-Resource-Policy`
 * under `/api/`), and the §4.6 default
 * `Cache-Control: private, no-store` unless a route chose a public policy.
 */
export function securityHeaders(): MiddlewareHandler<HeaderBindings> {
  return async (c, next) => {
    await next();
    const options = {
      appOrigin: c.env?.APP_ORIGIN ?? null,
      coversBaseUrl: c.env?.COVERS_BASE_URL ?? null,
      sentryDsn: c.env?.SENTRY_DSN ?? null,
    };
    // Pages the Worker renders (SEO routes, §7.4) match the static `_headers` set.
    const headers = c.req.path.startsWith("/api/")
      ? buildApiSecurityHeaders(options)
      : buildSecurityHeaders(options);
    // A route may tighten Referrer-Policy (`/go` sends `no-referrer`, §4.7.17).
    const referrer = c.res.headers.get("Referrer-Policy");
    for (const [name, value] of Object.entries(headers)) c.res.headers.set(name, value);
    if (referrer === "no-referrer") c.res.headers.set("Referrer-Policy", referrer);
    if (!c.res.headers.has("Cache-Control")) {
      c.res.headers.set("Cache-Control", "private, no-store");
    }
  };
}

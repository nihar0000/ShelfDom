/** The exact Content-Security-Policy from SPEC.md §6.5 (staging and production). */
export const EXPECTED_CSP =
  "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://covers.openlibrary.org https://*.archive.org https://books.google.com https://books.googleusercontent.com https://lh3.googleusercontent.com; font-src 'self'; connect-src 'self' https://cloudflareinsights.com https://*.sentry.io; frame-src https://challenges.cloudflare.com; worker-src 'self'; manifest-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";

/** The local-development policy: identical minus `upgrade-insecure-requests` (§6.5). */
export const EXPECTED_CSP_LOCAL = EXPECTED_CSP.replace("; upgrade-insecure-requests", "");

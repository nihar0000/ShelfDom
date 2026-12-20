/**
 * Worker error tracking (SPEC.md §7.5): active only when `SENTRY_DSN` is set.
 * `release` is the build version (git SHA), `environment` is `APP_ENV`.
 */
import { type CloudflareOptions, captureException } from "@sentry/cloudflare";
import { SENTRY_BASE_OPTIONS, scrubEvent } from "../../shared/observability.ts";
import { APP_VERSION, type Bindings } from "../env.ts";

export function sentryOptions(env: Bindings): CloudflareOptions | undefined {
  if (!env.SENTRY_DSN) return undefined;
  return {
    dsn: env.SENTRY_DSN,
    release: APP_VERSION,
    environment: env.APP_ENV,
    ...SENTRY_BASE_OPTIONS,
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: (event) => scrubEvent(event),
  };
}

/** Report an unexpected error; a no-op when Sentry isn't initialized. */
export function reportError(error: unknown): void {
  captureException(error);
}

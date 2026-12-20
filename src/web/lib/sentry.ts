/**
 * Browser error tracking (SPEC.md §7.5): active only when `VITE_SENTRY_DSN` is
 * set at build time. The SDK is a separate chunk loaded after start-up, so it
 * never weighs on the first load (§3.8 budgets) and is never fetched without a DSN.
 */
import { SENTRY_BASE_OPTIONS, scrubEvent } from "../../shared/observability.ts";

declare const __APP_VERSION__: string;

// `?.`: the pre-render script imports this in Node, where Vite has not filled `import.meta.env`.
const DSN: string | undefined = import.meta.env?.VITE_SENTRY_DSN;

let sdk: Promise<typeof import("@sentry/react")> | null = null;

function load() {
  sdk ??= import("@sentry/react").then((Sentry) => {
    Sentry.init({
      dsn: DSN,
      release: __APP_VERSION__,
      environment: import.meta.env.MODE,
      ...SENTRY_BASE_OPTIONS,
      beforeSend: (event) => scrubEvent(event),
      beforeSendTransaction: (event) => scrubEvent(event),
    });
    return Sentry;
  });
  return sdk;
}

export function initSentry(): void {
  if (DSN) void load().catch(() => undefined);
}

/** Report an error caught by a route error boundary; a no-op without a DSN. */
export function reportError(error: unknown): void {
  if (DSN)
    void load().then(
      (Sentry) => Sentry.captureException(error),
      () => undefined,
    );
}

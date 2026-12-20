import { useEffect } from "react";
import { useRouteError } from "react-router";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { t } from "../../i18n/t.ts";
import { reportError } from "../../lib/sentry.ts";
import { ErrorState } from "../ui/error-state.tsx";

/**
 * Route-level error boundary (§7.5): renders `ErrorState` instead of a blank page.
 * Unexpected errors go to Sentry when `VITE_SENTRY_DSN` is set; offline load failures don't.
 */
export function RouteError() {
  const error = useRouteError();
  // FR-PWA-02: offline, a route whose code or data can't load shows the offline state.
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  usePageTitle(t(offline ? "offline.title" : "errorBoundary.title"));
  useEffect(() => {
    if (!offline) reportError(error);
  }, [error, offline]);
  const requestId =
    error !== null &&
    typeof error === "object" &&
    "requestId" in error &&
    typeof error.requestId === "string"
      ? error.requestId
      : null;
  return (
    <main id="main" className="px-4">
      <ErrorState
        headingLevel="h1"
        title={t(offline ? "offline.heading" : "errorBoundary.heading")}
        description={t(offline ? "offline.body" : "errorBoundary.body")}
        requestId={offline ? null : requestId}
        onRetry={() => window.location.reload()}
      />
    </main>
  );
}

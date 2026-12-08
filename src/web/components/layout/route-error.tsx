import { useRouteError } from "react-router";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { t } from "../../i18n/t.ts";
import { ErrorState } from "../ui/error-state.tsx";

/**
 * Route-level error boundary (§7.5): renders `ErrorState` instead of a blank page.
 * Sentry reporting is attached here once `VITE_SENTRY_DSN` is configured (M6).
 */
export function RouteError() {
  const error = useRouteError();
  usePageTitle(t("errorBoundary.title"));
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
        title={t("errorBoundary.heading")}
        description={t("errorBoundary.body")}
        requestId={requestId}
        onRetry={() => window.location.reload()}
      />
    </main>
  );
}

/** Shared §5.6 states: list skeletons, the offline state and the generic error with a request reference. */
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { ErrorState } from "../ui/error-state.tsx";
import { Skeleton } from "../ui/skeleton.tsx";

export function ListSkeleton({ rows = 4, grid = false }: { rows?: number; grid?: boolean }) {
  const keys = Array.from({ length: rows }, (_, n) => `skeleton-${n}`);
  return (
    <div
      aria-busy="true"
      className={
        grid ? "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" : "flex flex-col gap-3"
      }
    >
      {keys.map((key) =>
        grid ? <Skeleton key={key} variant="cover" /> : <Skeleton key={key} className="h-20" />,
      )}
    </div>
  );
}

export function QueryError({
  error,
  onRetry,
  headingLevel = "h2",
}: {
  error: unknown;
  onRetry: () => void;
  headingLevel?: "h1" | "h2";
}) {
  // FR-PWA-02: API-backed screens show an offline state when the network is gone.
  const offline = isApiError(error) && error.code === "NETWORK";
  return (
    <ErrorState
      headingLevel={headingLevel}
      title={t(offline ? "offline.heading" : "errorBoundary.heading")}
      description={t(offline ? "offline.body" : "errorBoundary.body")}
      requestId={isApiError(error) && !offline ? error.requestId : null}
      onRetry={onRetry}
    />
  );
}

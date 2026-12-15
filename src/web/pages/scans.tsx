/** `/scans` (SPEC.md E-2.12, FR-SCAN-12): scans read but not yet added to the shelf. */
import { Link } from "react-router";
import { formatDisplayDate } from "../../shared/dates.ts";
import { PageHeader } from "../components/layout/page-header.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { ErrorState } from "../components/ui/error-state.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useUnfinishedScans } from "../hooks/use-scans.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";

export function ScansPage() {
  usePageTitle(t("scans.title"));
  const scans = useUnfinishedScans();
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("scans.title")} subtitle={t("scans.subtitle")} />
      {scans.isPending ? (
        <div aria-busy="true">
          <Skeleton variant="text" lines={4} />
        </div>
      ) : scans.isError ? (
        <ErrorState
          title={t("errorBoundary.heading")}
          description={t("errorBoundary.body")}
          requestId={isApiError(scans.error) ? scans.error.requestId : null}
          onRetry={() => void scans.refetch()}
        />
      ) : scans.data.items.length === 0 ? (
        <EmptyState
          title={t("scans.emptyHeading")}
          description={t("scans.emptyBody")}
          action={
            <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
              {t("home.scanShelf")}
            </Link>
          }
        />
      ) : (
        <ul className="flex max-w-2xl flex-col gap-3">
          {scans.data.items.map((scan) => (
            <Card as="li" key={scan.id} className="flex items-center justify-between gap-3 p-4">
              <div className="flex flex-col">
                <span className="font-semibold">{scan.shelfLabel}</span>
                <span className="text-ink-muted text-sm">
                  {t("scans.detected", { count: scan.detectedCount })} ·{" "}
                  {formatDisplayDate(Date.parse(scan.createdAt), Date.now())}
                </span>
              </div>
              <Link
                to={`/scan/${scan.id}`}
                className={buttonClasses("secondary", "sm", "no-underline")}
              >
                {t("scans.resume")}
              </Link>
            </Card>
          ))}
        </ul>
      )}
    </>
  );
}

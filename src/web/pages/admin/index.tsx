/** `/admin` (SPEC.md §2.1, FR-ADMIN-01): platform metrics and budgets. */
import { Link } from "react-router";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../../components/layout/page-states.tsx";
import { buttonClasses } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { useAdminMetrics } from "../../hooks/use-admin.ts";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { type MessageKey, t } from "../../i18n/t.ts";

/** Sentry's issue list; the project is chosen in Sentry after sign-in. */
const ERROR_TRACKING_URL = "https://sentry.io/issues/";

export function AdminMetricsPage() {
  usePageTitle(t("admin.title"));
  const metrics = useAdminMetrics();
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader
        title={t("admin.title")}
        action={
          <Link to="/admin/reports" className={buttonClasses("primary", "md", "no-underline")}>
            {t("admin.reports")}
          </Link>
        }
      />
      {metrics.isPending ? (
        <ListSkeleton rows={4} />
      ) : metrics.isError ? (
        <QueryError error={metrics.error} onRetry={() => void metrics.refetch()} />
      ) : (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {(
              [
                ["admin.members", metrics.data.members.total],
                ["admin.activeToday", metrics.data.members.activeToday],
                ["admin.active7d", metrics.data.members.active7d],
                ["admin.listings", metrics.data.listingsActive],
                ["admin.offersToday", metrics.data.offersToday],
                ["admin.trades7d", metrics.data.tradesCompleted7d],
                ["admin.reportsOpen", metrics.data.reportsOpen],
                ["admin.aiToday", `${metrics.data.ai.requestsToday} / ${metrics.data.ai.budget}`],
                [
                  "admin.emailToday",
                  `${metrics.data.email.sentToday} / ${metrics.data.email.budget}`,
                ],
              ] as [MessageKey, number | string][]
            ).map(([key, value]) => (
              <Card key={key} className="flex flex-col gap-1 p-4">
                <dt className="text-ink-muted text-sm">{t(key)}</dt>
                <dd className="font-display text-2xl tabular-nums">{value}</dd>
              </Card>
            ))}
          </dl>
          <p>
            <a href={ERROR_TRACKING_URL} target="_blank" rel="noopener noreferrer">
              {t("admin.errorTracking")}
            </a>
          </p>
        </div>
      )}
    </>
  );
}

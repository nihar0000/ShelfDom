/** `/admin/reports` (SPEC.md §2.1, FR-ADMIN-02): the report queue, oldest first. */
import { useSearchParams } from "react-router";
import { REPORT_STATUS, type ReportStatus } from "../../../shared/enums.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../../components/layout/page-states.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../../components/ui/pagination-sentinel.tsx";
import { Tabs } from "../../components/ui/tabs.tsx";
import { useAdminReports } from "../../hooks/use-admin.ts";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { t } from "../../i18n/t.ts";
import { ReportRow } from "./report-row.tsx";

function ReportList({ status }: { status: ReportStatus }) {
  const reports = useAdminReports(status);
  if (reports.isPending) return <ListSkeleton />;
  if (reports.isError)
    return <QueryError error={reports.error} onRetry={() => void reports.refetch()} />;
  const items = reports.data.pages.flatMap((page) => page.items);
  if (items.length === 0)
    return <EmptyState title={t("admin.queueEmpty")} description={t("admin.queueEmptyBody")} />;
  return (
    <>
      <ul>
        {items.map((report) => (
          <ReportRow key={report.id} report={report} />
        ))}
      </ul>
      <PaginationSentinel
        hasMore={reports.hasNextPage}
        loading={reports.isFetchingNextPage}
        onLoadMore={() => void reports.fetchNextPage()}
        loadMoreLabel={t("explore.loadMore")}
        loadingLabel={t("wanted.loadingMore")}
      />
    </>
  );
}

export function AdminReportsPage() {
  usePageTitle(t("admin.reports"));
  const [params, setParams] = useSearchParams();
  const status = REPORT_STATUS.find((value) => value === params.get("status")) ?? "open";
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("admin.reports")} />
      <Tabs
        label={t("admin.reports")}
        value={status}
        onValueChange={(value) => setParams({ status: value }, { replace: true })}
        items={REPORT_STATUS.map((value) => ({
          value,
          label: t(`admin.status_${value}`),
          content: value === status ? <ReportList status={value} /> : null,
        }))}
      />
    </>
  );
}

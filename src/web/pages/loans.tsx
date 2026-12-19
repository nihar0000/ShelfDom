/** `/loans` (SPEC.md §2.1, FR-LOAN-06): tabs Lent out, Borrowed and History; the tab lives in the URL. */
import { Link, useSearchParams } from "react-router";
import { LoanRow } from "../components/domain/loan-row.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { Tabs } from "../components/ui/tabs.tsx";
import { LOAN_TABS, type LoanTab, useLoans } from "../hooks/use-loans.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { type MessageKey, t } from "../i18n/t.ts";

const TAB: Record<LoanTab, { label: MessageKey; empty: MessageKey; body: MessageKey }> = {
  lent: { label: "loans.lentOut", empty: "loans.emptyLentOut", body: "loans.emptyLentOutBody" },
  borrowed: {
    label: "loans.borrowed",
    empty: "loans.emptyBorrowed",
    body: "loans.emptyBorrowedBody",
  },
  history: { label: "loans.history", empty: "loans.emptyHistory", body: "loans.emptyHistoryBody" },
};

function LoanList({ tab }: { tab: LoanTab }) {
  const loans = useLoans(tab);
  if (loans.isPending) return <ListSkeleton />;
  if (loans.isError) return <QueryError error={loans.error} onRetry={() => void loans.refetch()} />;
  const items = loans.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <EmptyState
        title={t(TAB[tab].empty)}
        description={t(TAB[tab].body)}
        {...(tab === "borrowed"
          ? {}
          : {
              action: (
                <Link to="/library" className={buttonClasses("primary", "md", "no-underline")}>
                  {t("loans.toLibrary")}
                </Link>
              ),
            })}
      />
    );
  }
  // FR-LOAN-06: overdue loans first on the Lent out tab.
  const sorted =
    tab === "lent" ? [...items].sort((a, b) => Number(b.overdue) - Number(a.overdue)) : items;
  return (
    <>
      <ul>
        {sorted.map((loan) => (
          <LoanRow key={loan.id} loan={loan} />
        ))}
      </ul>
      <PaginationSentinel
        hasMore={loans.hasNextPage}
        loading={loans.isFetchingNextPage}
        onLoadMore={() => void loans.fetchNextPage()}
        loadMoreLabel={t("explore.loadMore")}
        loadingLabel={t("wanted.loadingMore")}
      />
    </>
  );
}

export function LoansPage() {
  usePageTitle(t("loans.title"));
  const [params, setParams] = useSearchParams();
  const tab = LOAN_TABS.find((value) => value === params.get("tab")) ?? "lent";
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("loans.title")} />
      <Tabs
        label={t("loans.title")}
        value={tab}
        onValueChange={(value) => setParams({ tab: value }, { replace: true })}
        items={LOAN_TABS.map((value) => ({
          value,
          label: t(TAB[value].label),
          content: value === tab ? <LoanList tab={value} /> : null,
        }))}
      />
    </>
  );
}

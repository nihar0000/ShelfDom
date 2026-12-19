/** `/saved` (SPEC.md §2.1, FR-LIST-08): saved listings, with unavailable ones marked. */
import { Link } from "react-router";
import { ListingCard } from "../components/domain/listing-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { useSaved, useToggleSave } from "../hooks/use-listings.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

export function SavedPage() {
  usePageTitle(t("saved.title"));
  const saved = useSaved();
  const toggle = useToggleSave();
  const items = saved.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("saved.title")} />
      {saved.isPending ? (
        <ListSkeleton grid rows={8} />
      ) : saved.isError ? (
        <QueryError error={saved.error} onRetry={() => void saved.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t("saved.emptyHeading")}
          description={t("saved.emptyBody")}
          action={
            <Link to="/explore" className={buttonClasses("primary", "md", "no-underline")}>
              {t("nav.explore")}
            </Link>
          }
        />
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((listing) => (
              <ListingCard
                key={listing.copyId}
                listing={listing}
                footer={
                  <div className="flex flex-wrap items-center gap-2 px-2">
                    {listing.stillAvailable ? null : (
                      <Badge tone="outline">{t("saved.gone")}</Badge>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`${t("saved.remove")}: ${listing.work.title}`}
                      onClick={() => toggle.mutate({ copyId: listing.copyId, save: false })}
                    >
                      {t("saved.remove")}
                    </Button>
                  </div>
                }
              />
            ))}
          </ul>
          <PaginationSentinel
            hasMore={saved.hasNextPage}
            loading={saved.isFetchingNextPage}
            onLoadMore={() => void saved.fetchNextPage()}
            loadMoreLabel={t("explore.loadMore")}
            loadingLabel={t("explore.loadingMore")}
          />
        </>
      )}
    </>
  );
}

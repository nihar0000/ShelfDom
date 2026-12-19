/**
 * `/wanted/:wantedId` (SPEC.md §2.1, FR-WANT-02 to 04): an entry's settings
 * and the nearby copies that match it. Fulfilled entries open too (§4.7.9).
 */

import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AffiliateLinksFor } from "../components/domain/affiliate-links.tsx";
import { BookCover } from "../components/domain/book-cover.tsx";
import { ListingCard } from "../components/domain/listing-card.tsx";
import { WantedForm } from "../components/domain/wanted-form.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import {
  usePatchWanted,
  useRemoveWanted,
  useWanted,
  useWantedMatches,
} from "../hooks/use-wanted.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { byline, formatPrice } from "../lib/format.ts";

export function WantedDetailPage() {
  const { wantedId = "" } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const wanted = useWanted(wantedId);
  const active = wanted.data?.status === "active";
  const matches = useWantedMatches(wantedId, active);
  const patch = usePatchWanted(wantedId);
  const remove = useRemoveWanted();
  const [editing, setEditing] = useState(false);
  const item = wanted.data;
  usePageTitle(item?.work.title ?? t("wanted.title"));

  if (wanted.isPending) return <ListSkeleton />;
  if (wanted.isError && !isApiError(wanted.error, "NOT_FOUND")) {
    return (
      <QueryError headingLevel="h1" error={wanted.error} onRetry={() => void wanted.refetch()} />
    );
  }
  if (!item) {
    return (
      <EmptyState
        headingLevel="h1"
        title={t("errors.NOT_FOUND")}
        description=""
        action={
          <Link to="/wanted" className={buttonClasses("primary", "md", "no-underline")}>
            {t("wanted.title")}
          </Link>
        }
      />
    );
  }

  const found = matches.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <meta name="robots" content="noindex" />
      <div className="flex flex-col gap-6 md:flex-row">
        <BookCover
          title={item.work.title}
          authors={item.work.authors}
          cover={item.work.cover}
          size="md"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 tabIndex={-1}>{item.work.title}</h1>
          {item.work.authors.length > 0 ? (
            <p className="text-ink-muted">{byline(item.work.authors)}</p>
          ) : null}
          {active ? null : <p role="status">{t("wanted.fulfilled")}</p>}
          {active ? (
            <Card className="flex flex-col gap-3 p-4">
              {editing ? (
                <WantedForm
                  initial={item}
                  submitLabel={t("wanted.save")}
                  pending={patch.isPending}
                  error={patch.error}
                  onCancel={() => setEditing(false)}
                  onSubmit={(values) =>
                    patch.mutate(values, {
                      onSuccess: () => {
                        toast({ title: t("settings.saved"), tone: "success" });
                        setEditing(false);
                      },
                    })
                  }
                />
              ) : (
                <>
                  <p>
                    {item.maxPriceCents === null
                      ? t("wanted.anyPrice")
                      : t("wanted.upTo", { price: formatPrice(item.maxPriceCents) })}
                    {" · "}
                    {t("wanted.within", { km: item.radiusKm })}
                  </p>
                  {item.note ? (
                    <p className="whitespace-pre-line text-ink-muted">{item.note}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-3">
                    <Button variant="secondary" onClick={() => setEditing(true)}>
                      {t("wanted.edit")}
                    </Button>
                    <Button
                      variant="ghost"
                      loading={remove.isPending}
                      loadingText={t("common.saving")}
                      onClick={() =>
                        remove.mutate(wantedId, {
                          onSuccess: () => {
                            toast({ title: t("wanted.removed"), tone: "success" });
                            void navigate("/wanted");
                          },
                        })
                      }
                    >
                      {t("wanted.remove")}
                    </Button>
                  </div>
                </>
              )}
            </Card>
          ) : null}
        </div>
      </div>

      {active ? (
        <section aria-labelledby="matches-heading" className="mt-8 flex flex-col gap-3">
          <h2 id="matches-heading" className="font-display text-xl">
            {t("wanted.matchesHeading")}
          </h2>
          {matches.isPending ? (
            <ListSkeleton grid rows={4} />
          ) : matches.isError ? (
            <QueryError error={matches.error} onRetry={() => void matches.refetch()} />
          ) : found.length === 0 ? (
            <>
              <p>{t("wanted.noMatches")}</p>
              <AffiliateLinksFor workId={item.work.id} />
            </>
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {found.map((listing) => (
                  <ListingCard key={listing.copyId} listing={listing} />
                ))}
              </ul>
              <PaginationSentinel
                hasMore={matches.hasNextPage}
                loading={matches.isFetchingNextPage}
                onLoadMore={() => void matches.fetchNextPage()}
                loadMoreLabel={t("wanted.loadMore")}
                loadingLabel={t("wanted.loadingMore")}
              />
            </>
          )}
        </section>
      ) : null}
    </>
  );
}

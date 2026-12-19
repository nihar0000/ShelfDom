/**
 * `/u/:handle` (SPEC.md §2.1, FR-PROF-03, FR-SAFE-01/03): a member's listings,
 * shelf and reviews. Visitors only ever receive public profiles, so a page
 * that renders is indexable.
 */
import { Ban, Flag } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { formatDisplayDate } from "../../shared/dates.ts";
import type { Review } from "../../shared/schemas/trades.ts";
import { BlockDialog } from "../components/domain/block-dialog.tsx";
import { BookCover } from "../components/domain/book-cover.tsx";
import { ListingCard } from "../components/domain/listing-card.tsx";
import { partyName } from "../components/domain/offer-card.tsx";
import { RatingStars } from "../components/domain/rating-stars.tsx";
import { ReportDialog } from "../components/domain/report-dialog.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Avatar } from "../components/ui/avatar.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import {
  useProfile,
  useProfileReviews,
  useProfileShelf,
  useSetBlocked,
} from "../hooks/use-safety.ts";
import { useSession } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";

function ReviewList({ reviews }: { reviews: readonly Review[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {reviews.map((review) => (
        <li
          key={review.id}
          className="flex flex-col gap-1 border-border border-b pb-3 last:border-b-0"
        >
          <RatingStars average={review.rating} />
          {review.comment ? <p className="whitespace-pre-line">{review.comment}</p> : null}
          <span className="text-ink-muted text-xs">
            {partyName(review.reviewer)} ·{" "}
            {formatDisplayDate(Date.parse(review.createdAt), Date.now())}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ProfilePage() {
  const { handle = "" } = useParams();
  const me = useSession().data;
  const member = me?.status === "active" ? me : null;
  const { toast } = useToast();
  const profile = useProfile(handle.toLowerCase());
  const [showShelf, setShowShelf] = useState(false);
  const [showReviews, setShowReviews] = useState(false);
  const [dialog, setDialog] = useState<"report" | "block" | null>(null);
  const shelf = useProfileShelf(handle.toLowerCase(), showShelf);
  const reviews = useProfileReviews(handle.toLowerCase(), showReviews);
  const unblock = useSetBlocked();
  const user = profile.data?.user;
  usePageTitle(user ? `${user.displayName} (@${user.handle})` : t("profile.notFoundHeading"));

  if (profile.isPending) return <ListSkeleton rows={3} />;
  if (profile.isError) {
    return isApiError(profile.error, "NOT_FOUND") ? (
      <>
        <meta name="robots" content="noindex" />
        <EmptyState
          headingLevel="h1"
          title={t("profile.notFoundHeading")}
          description={t("profile.notFoundBody")}
          action={
            <Link to="/explore" className={buttonClasses("primary", "md", "no-underline")}>
              {t("nav.explore")}
            </Link>
          }
        />
      </>
    ) : (
      <QueryError headingLevel="h1" error={profile.error} onRetry={() => void profile.refetch()} />
    );
  }
  if (!user) return null;

  const data = profile.data;
  const self = member?.id === user.id;
  const works = showShelf
    ? (shelf.data?.pages.flatMap((page) => page.items) ?? [])
    : data.shelfPreview;
  const allReviews = showReviews
    ? (reviews.data?.pages.flatMap((page) => page.items) ?? [])
    : data.reviews;

  return (
    <>
      <meta
        name="description"
        content={`${user.displayName}'s shelf on Shelfdom: ${data.listings.length} books on offer.`}
      />
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <Avatar avatar={user.avatar} displayName={user.displayName} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 tabIndex={-1}>{user.displayName}</h1>
          <p className="text-ink-muted">@{user.handle}</p>
          {user.crestTier ? (
            <p className="font-display" style={{ color: `var(--color-tier-${user.crestTier})` }}>
              {t("profile.tier", { tier: t(`crest.tiers.${user.crestTier}`) })}
            </p>
          ) : null}
          <RatingStars average={user.rating.average} count={user.rating.count} />
          <p className="text-sm">
            {t("profile.memberSince", {
              date: formatDisplayDate(Date.parse(user.memberSince), Date.now()),
            })}
            {" · "}
            {t("profile.trades", { count: user.tradesCompleted })}
            {user.areaLabel ? ` · ${user.areaLabel}` : ""}
          </p>
          {data.bio ? <p className="whitespace-pre-line">{data.bio}</p> : null}
        </div>
        {member && !self ? (
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon={<Flag className="size-4" />}
              onClick={() => setDialog("report")}
            >
              {t("profile.report")}
            </Button>
            {data.isBlockedByMe ? (
              <Button
                variant="ghost"
                size="sm"
                loading={unblock.isPending}
                onClick={() =>
                  unblock.mutate(
                    { handle: user.handle, blocked: false },
                    {
                      onSuccess: () =>
                        toast({
                          title: t("privacySettings.unblocked", { handle: `@${user.handle}` }),
                          tone: "success",
                        }),
                    },
                  )
                }
              >
                {t("profile.unblock")}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                icon={<Ban className="size-4" />}
                onClick={() => setDialog("block")}
              >
                {t("profile.block")}
              </Button>
            )}
          </div>
        ) : null}
      </header>

      <div className="flex flex-col gap-8">
        <section aria-labelledby="listings-heading" className="flex flex-col gap-3">
          <h2 id="listings-heading" className="font-display text-xl">
            {t("profile.listingsHeading")}
          </h2>
          {data.listings.length === 0 ? (
            <p>{t("profile.noListings", { name: user.displayName })}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {data.listings.map((listing) => (
                <ListingCard key={listing.copyId} listing={listing} />
              ))}
            </ul>
          )}
        </section>

        {data.shelfPreview.length > 0 ? (
          <section aria-labelledby="shelf-heading" className="flex flex-col gap-3">
            <h2 id="shelf-heading" className="font-display text-xl">
              {t("profile.shelfHeading")}
            </h2>
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {works.map((work) => (
                <li key={work.id}>
                  <Link to={`/b/${work.id}`} aria-label={work.title} className="block">
                    <BookCover
                      title={work.title}
                      authors={work.authors}
                      cover={work.cover}
                      size="sm"
                    />
                  </Link>
                </li>
              ))}
            </ul>
            {showShelf ? (
              <PaginationSentinel
                hasMore={shelf.hasNextPage}
                loading={shelf.isPending || shelf.isFetchingNextPage}
                onLoadMore={() => void shelf.fetchNextPage()}
                loadMoreLabel={t("explore.loadMore")}
                loadingLabel={t("wanted.loadingMore")}
              />
            ) : (
              <div>
                <Button variant="ghost" onClick={() => setShowShelf(true)}>
                  {t("profile.viewShelf")}
                </Button>
              </div>
            )}
          </section>
        ) : null}

        <section aria-labelledby="reviews-heading" className="flex flex-col gap-3">
          <h2 id="reviews-heading" className="font-display text-xl">
            {t("profile.reviewsHeading")}
          </h2>
          {data.reviews.length === 0 ? (
            <p>{t("profile.noReviews")}</p>
          ) : (
            <>
              <ReviewList reviews={allReviews} />
              {showReviews ? (
                <PaginationSentinel
                  hasMore={reviews.hasNextPage}
                  loading={reviews.isPending || reviews.isFetchingNextPage}
                  onLoadMore={() => void reviews.fetchNextPage()}
                  loadMoreLabel={t("explore.loadMore")}
                  loadingLabel={t("wanted.loadingMore")}
                />
              ) : user.rating.count > data.reviews.length ? (
                <div>
                  <Button variant="ghost" onClick={() => setShowReviews(true)}>
                    {t("profile.viewReviews")}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>

      {dialog === "report" ? (
        <ReportDialog targetType="user" targetId={user.id} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "block" ? (
        <BlockDialog handle={user.handle} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

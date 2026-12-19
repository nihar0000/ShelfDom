/** `/offers` (SPEC.md §2.1, FR-OFF-05): tabs Needs your reply, Sent and Closed; the tab lives in the URL. */
import { Link, useOutletContext, useSearchParams } from "react-router";
import type { Me } from "../../shared/schemas/me.ts";
import { OFFER_BOXES, type OfferBox } from "../../shared/schemas/offers.ts";
import { OfferCard } from "../components/domain/offer-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { Tabs } from "../components/ui/tabs.tsx";
import { useOffers } from "../hooks/use-offers.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { type MessageKey, t } from "../i18n/t.ts";

const BOX_LABEL: Record<OfferBox, MessageKey> = {
  needs_reply: "offers.needsReply",
  sent: "offers.sent",
  closed: "offers.closed",
};
const BOX_EMPTY: Record<OfferBox, MessageKey> = {
  needs_reply: "offers.emptyNeedsReply",
  sent: "offers.emptySent",
  closed: "offers.emptyClosed",
};

function OfferBoxList({ box, me }: { box: OfferBox; me: string }) {
  const offers = useOffers(box);
  const items = offers.data?.pages.flatMap((page) => page.items) ?? [];
  if (offers.isPending) return <ListSkeleton />;
  if (offers.isError)
    return <QueryError error={offers.error} onRetry={() => void offers.refetch()} />;
  if (items.length === 0) {
    return (
      <EmptyState
        title={t(BOX_EMPTY[box])}
        description={t("offers.emptyBody")}
        action={
          <Link to="/explore" className={buttonClasses("primary", "md", "no-underline")}>
            {t("offers.browse")}
          </Link>
        }
      />
    );
  }
  return (
    <>
      <ul className="flex flex-col gap-3">
        {items.map((offer) => (
          <OfferCard key={offer.id} offer={offer} me={me} link />
        ))}
      </ul>
      <PaginationSentinel
        hasMore={offers.hasNextPage}
        loading={offers.isFetchingNextPage}
        onLoadMore={() => void offers.fetchNextPage()}
        loadMoreLabel={t("explore.loadMore")}
        loadingLabel={t("wanted.loadingMore")}
      />
    </>
  );
}

export function OffersPage() {
  usePageTitle(t("offers.title"));
  const user = useOutletContext<Me>();
  const [params, setParams] = useSearchParams();
  const box = OFFER_BOXES.find((value) => value === params.get("box")) ?? "needs_reply";
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("offers.title")} />
      <Tabs
        label={t("offers.title")}
        value={box}
        onValueChange={(value) => setParams({ box: value }, { replace: true })}
        items={OFFER_BOXES.map((value) => ({
          value,
          label: t(BOX_LABEL[value]),
          content: value === box ? <OfferBoxList box={value} me={user.id} /> : null,
        }))}
      />
    </>
  );
}

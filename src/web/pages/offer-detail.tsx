/**
 * `/offers/:offerId` (SPEC.md §2.1, FR-OFF-05 to 10): the current round with
 * its actions, the negotiation history, and links to the conversation and trade.
 */
import { Link, useNavigate, useOutletContext, useParams } from "react-router";
import type { Me } from "../../shared/schemas/me.ts";
import { OfferActions, OfferCard } from "../components/domain/offer-card.tsx";
import { SafetyBanner } from "../components/domain/safety-banner.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { useOffer } from "../hooks/use-offers.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";

export function OfferDetailPage() {
  const { offerId = "" } = useParams();
  const user = useOutletContext<Me>();
  const navigate = useNavigate();
  const detail = useOffer(offerId);
  usePageTitle(detail.data?.offer.copy.work.title ?? t("offers.title"));

  if (detail.isPending) return <ListSkeleton rows={2} />;
  if (detail.isError) {
    return isApiError(detail.error, "NOT_FOUND") ? (
      <EmptyState
        headingLevel="h1"
        title={t("offers.notFound")}
        description=""
        action={
          <Link to="/offers" className={buttonClasses("primary", "md", "no-underline")}>
            {t("offers.title")}
          </Link>
        }
      />
    ) : (
      <QueryError headingLevel="h1" error={detail.error} onRetry={() => void detail.refetch()} />
    );
  }

  const { offer, history } = detail.data;
  const earlier = history.filter((round) => round.id !== offer.id);
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={offer.copy.work.title} />
      <div className="flex flex-col gap-4">
        <OfferCard offer={offer} me={user.id} />
        <OfferActions
          offer={offer}
          onDone={({ offerId: next, tradeId }) => {
            if (tradeId) void navigate(`/trades/${tradeId}`);
            else if (next !== offer.id) void navigate(`/offers/${next}`, { replace: true });
          }}
        />
        <div className="flex flex-wrap gap-3">
          {offer.tradeId ? (
            <Link
              to={`/trades/${offer.tradeId}`}
              className={buttonClasses("primary", "md", "no-underline")}
            >
              {t("offers.viewTrade")}
            </Link>
          ) : null}
          {offer.conversationId ? (
            <Link
              to={`/messages/${offer.conversationId}`}
              className={buttonClasses("secondary", "md", "no-underline")}
            >
              {t("offers.openConversation")}
            </Link>
          ) : null}
        </div>
        <SafetyBanner />
        {earlier.length > 0 ? (
          <section aria-labelledby="history-heading" className="flex flex-col gap-3">
            <h2 id="history-heading" className="font-display text-xl">
              {t("offers.history")}
            </h2>
            <ol className="flex flex-col gap-3">
              {earlier.map((round) => (
                <li key={round.id}>
                  <OfferCard offer={round} me={user.id} />
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </>
  );
}

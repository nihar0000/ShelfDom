/**
 * `/l/:copyId` (SPEC.md §2.1, FR-LIST-04 to 08, FR-OFF-01, FR-MSG-01,
 * FR-SAFE-01): one listing with offer, question, save and report actions.
 * A sold or withdrawn copy shows "This book has found a new home" and `noindex`.
 */
import { Bookmark, BookmarkCheck, Flag, MessageSquare } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { ListingDetail } from "../../shared/schemas/listings.ts";
import { BookCover } from "../components/domain/book-cover.tsx";
import { ConditionBadge } from "../components/domain/condition-badge.tsx";
import { DistanceTag } from "../components/domain/distance-tag.tsx";
import { ListingCard, listingPrice } from "../components/domain/listing-card.tsx";
import { OfferComposer } from "../components/domain/offer-composer.tsx";
import { RatingStars } from "../components/domain/rating-stars.tsx";
import { ReportDialog } from "../components/domain/report-dialog.tsx";
import { SafetyBanner } from "../components/domain/safety-banner.tsx";
import { QueryError } from "../components/layout/page-states.tsx";
import { Avatar } from "../components/ui/avatar.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { useListing, useToggleSave } from "../hooks/use-listings.ts";
import { useStartConversation } from "../hooks/use-messages.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useSession } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { byline, conditionLabel } from "../lib/format.ts";

function AskDialog({ listing, onClose }: { listing: ListingDetail; onClose: () => void }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const start = useStartConversation();
  const [body, setBody] = useState("");
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title={t("listing.ask")} description={listing.work.title}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!body.trim()) return;
            start.mutate(
              { copyId: listing.copyId, body: body.trim() },
              {
                onSuccess: ({ conversation }) => {
                  toast({ title: t("listing.askSent"), tone: "success" });
                  void navigate(`/messages/${conversation.id}`);
                },
              },
            );
          }}
        >
          <Field
            label={t("messages.composerLabel")}
            error={
              start.isError
                ? isApiError(start.error)
                  ? start.error.message
                  : t("errorBoundary.body")
                : null
            }
          >
            {(control) => (
              <Textarea
                {...control}
                rows={4}
                maxLength={2000}
                placeholder={t("listing.askPlaceholder")}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("copy.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!body.trim()}
              loading={start.isPending}
              loadingText={t("messages.sending")}
            >
              {t("messages.send")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Panel = "offer" | "ask" | "report" | null;

export function ListingPage() {
  const { copyId = "" } = useParams();
  const me = useSession().data;
  const member = me?.status === "active" ? me : null;
  const listing = useListing(copyId);
  const save = useToggleSave();
  const { toast } = useToast();
  const [panel, setPanel] = useState<Panel>(null);
  const data = listing.data;
  usePageTitle(
    data
      ? `${data.work.title}, ${conditionLabel(data.condition)} · ${listingPrice(data)}`
      : t("listing.openToOffers"),
  );

  if (listing.isPending) {
    return (
      <div aria-busy="true" className="flex gap-6">
        <Skeleton variant="cover" className="w-44" />
        <Skeleton variant="text" lines={6} className="flex-1" />
      </div>
    );
  }
  if (listing.isError) {
    if (
      isApiError(listing.error, "LISTING_GONE") ||
      isApiError(listing.error, "LISTING_NOT_FOUND")
    ) {
      const gone = isApiError(listing.error, "LISTING_GONE");
      return (
        <>
          <meta name="robots" content="noindex" />
          <EmptyState
            headingLevel="h1"
            title={gone ? t("listing.goneHeading") : t("listing.notFoundHeading")}
            description={gone ? t("listing.goneBody") : ""}
            action={
              <Link to="/explore" className={buttonClasses("primary", "md", "no-underline")}>
                {t("nav.explore")}
              </Link>
            }
          />
        </>
      );
    }
    return (
      <QueryError headingLevel="h1" error={listing.error} onRetry={() => void listing.refetch()} />
    );
  }

  const { work, seller } = listing.data;
  const mine = member?.id === seller.id;
  const next = encodeURIComponent(`/l/${copyId}`);

  return (
    <>
      <meta
        name="description"
        content={`${work.title}${work.authors.length ? ` by ${byline(work.authors)}` : ""}, offered by @${seller.handle} in the ${listing.data.areaLabel}. Make an offer on Shelfdom.`}
      />
      <div className="flex flex-col gap-6 md:flex-row">
        <BookCover
          title={work.title}
          authors={work.authors}
          cover={listing.data.edition?.cover ?? work.cover}
          size="lg"
          className="mx-auto md:mx-0"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 tabIndex={-1}>{work.title}</h1>
          {work.authors.length > 0 ? (
            <p className="text-ink-muted">{t("listing.by", { author: byline(work.authors) })}</p>
          ) : null}
          <p className="font-display text-2xl">{listingPrice(listing.data)}</p>
          <div className="flex flex-wrap items-center gap-3">
            <ConditionBadge condition={listing.data.condition} />
            <span className="text-sm">{t("listing.area", { area: listing.data.areaLabel })}</span>
            <DistanceTag km={listing.data.distanceKm} />
          </div>
          {listing.data.edition?.publisher || listing.data.edition?.publishDate ? (
            <p className="text-sm">
              <span className="font-semibold">{t("listing.edition")}: </span>
              {[listing.data.edition.publisher, listing.data.edition.publishDate]
                .filter(Boolean)
                .join(", ")}
            </p>
          ) : null}
          {listing.data.sellerNotes ? (
            <section aria-labelledby="notes-heading" className="flex flex-col gap-1">
              <h2 id="notes-heading" className="font-display text-lg">
                {t("listing.sellerNotes")}
              </h2>
              <p className="whitespace-pre-line">{listing.data.sellerNotes}</p>
            </section>
          ) : null}

          <div className="flex flex-wrap gap-3">
            {mine ? (
              <>
                <p className="w-full">{t("listing.yours")}</p>
                <Link
                  to={`/library/${copyId}`}
                  className={buttonClasses("secondary", "md", "no-underline")}
                >
                  {t("listing.manage")}
                </Link>
              </>
            ) : member ? (
              <>
                {listing.data.myOpenOfferId ? (
                  <Link
                    to={`/offers/${listing.data.myOpenOfferId}`}
                    className={buttonClasses("primary", "md", "no-underline")}
                  >
                    {t("listing.viewOffer")}
                  </Link>
                ) : (
                  <Button onClick={() => setPanel("offer")}>{t("listing.makeOffer")}</Button>
                )}
                <Button
                  variant="secondary"
                  icon={<MessageSquare className="size-4" />}
                  onClick={() => setPanel("ask")}
                >
                  {t("listing.ask")}
                </Button>
                <Button
                  variant="ghost"
                  aria-pressed={listing.data.savedByMe}
                  icon={
                    listing.data.savedByMe ? (
                      <BookmarkCheck className="size-4" />
                    ) : (
                      <Bookmark className="size-4" />
                    )
                  }
                  loading={save.isPending}
                  onClick={() =>
                    save.mutate(
                      { copyId, save: !listing.data.savedByMe },
                      {
                        onSuccess: () =>
                          toast({
                            title: listing.data.savedByMe
                              ? t("listing.unsavedToast")
                              : t("listing.savedToast"),
                            tone: "success",
                          }),
                        onError: (error) =>
                          toast({
                            title: isApiError(error) ? error.message : t("errorBoundary.body"),
                            tone: "error",
                          }),
                      },
                    )
                  }
                >
                  {listing.data.savedByMe ? t("listing.saved") : t("listing.save")}
                </Button>
                <Button
                  variant="ghost"
                  icon={<Flag className="size-4" />}
                  onClick={() => setPanel("report")}
                >
                  {t("listing.report")}
                </Button>
              </>
            ) : (
              <Link
                to={`/login?next=${next}`}
                className={buttonClasses("primary", "md", "no-underline")}
              >
                {t("listing.signInToOffer")}
              </Link>
            )}
          </div>
          <SafetyBanner />
        </div>
      </div>

      <Card
        as="section"
        aria-label={`@${seller.handle}`}
        className="mt-8 flex items-center gap-3 p-4"
      >
        <Avatar avatar={seller.avatar} displayName={seller.displayName} size="md" />
        <div className="flex flex-col">
          <Link to={`/u/${seller.handle}`} className="font-semibold">
            {seller.displayName} (@{seller.handle})
          </Link>
          <RatingStars average={seller.rating.average} count={seller.rating.count} />
        </div>
      </Card>

      {listing.data.otherListings.length > 0 ? (
        <section aria-labelledby="more-heading" className="mt-8 flex flex-col gap-3">
          <h2 id="more-heading" className="font-display text-xl">
            {t("listing.moreFromSeller", { handle: `@${seller.handle}` })}
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {listing.data.otherListings.map((other) => (
              <ListingCard key={other.copyId} listing={other} />
            ))}
          </ul>
        </section>
      ) : null}

      {panel === "offer" ? (
        <OfferComposer listing={listing.data} onClose={() => setPanel(null)} />
      ) : null}
      {panel === "ask" ? <AskDialog listing={listing.data} onClose={() => setPanel(null)} /> : null}
      {panel === "report" ? (
        <ReportDialog targetType="copy" targetId={copyId} onClose={() => setPanel(null)} />
      ) : null}
    </>
  );
}

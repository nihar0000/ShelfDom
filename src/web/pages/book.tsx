/**
 * `/b/:workId/:slug?` (SPEC.md §2.1, §4.7.6, §5.6 book page): cover, details,
 * editions, copies nearby with their listings (FR-LIST-01), wanted count, the
 * wanted-list button (FR-WANT-01), the member's own copies, the Tale
 * (FR-TALE) and "Buy new" links (FR-AFF-01); server-side head tags arrive in M6 (§7.5).
 */
import { MapPin, ScrollText } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { Work } from "../../shared/schemas/books.ts";
import type { Me } from "../../shared/schemas/me.ts";
import { AddToShelfButton } from "../components/domain/add-to-shelf-button.tsx";
import { AffiliateLinks } from "../components/domain/affiliate-links.tsx";
import { BookCover } from "../components/domain/book-cover.tsx";
import { ListingCard } from "../components/domain/listing-card.tsx";
import { requestPushPrompt } from "../components/domain/push-prompt.tsx";
import { TalePanel } from "../components/domain/tale-panel.tsx";
import { WantedForm } from "../components/domain/wanted-form.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { ErrorState } from "../components/ui/error-state.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { useBook } from "../hooks/use-books.ts";
import { useWorkListings } from "../hooks/use-listings.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useSession } from "../hooks/use-session.ts";
import { useCreateWanted } from "../hooks/use-wanted.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { byline, formatPrice } from "../lib/format.ts";

/** FR-WANT-01: add the book with price, distance and alert settings. */
function AddWantedButton({ work, member }: { work: Work; member: Me }) {
  const { toast } = useToast();
  const create = useCreateWanted();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        icon={<ScrollText className="size-4" />}
        onClick={() => setOpen(true)}
      >
        {t("wanted.add")}
      </Button>
      {open ? (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent title={t("wanted.add")} description={work.title}>
            <WantedForm
              initial={{
                maxPriceCents: null,
                radiusKm: member.defaultRadiusKm,
                alertMode: "instant",
                note: null,
              }}
              submitLabel={t("wanted.add")}
              pending={create.isPending}
              error={create.error}
              onCancel={() => setOpen(false)}
              onSubmit={({ note, ...values }) =>
                create.mutate(
                  { workId: work.id, ...values, ...(note ? { note } : {}) },
                  {
                    onSuccess: () => {
                      toast({ title: t("wanted.added"), tone: "success" });
                      setOpen(false);
                      requestPushPrompt();
                    },
                  },
                )
              }
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

export function BookPage() {
  const { workId = "" } = useParams();
  const book = useBook(workId);
  const session = useSession();
  const member = session.data?.status === "active" ? session.data : null;
  usePageTitle(book.data?.work.title ?? t("book.description"));
  const hasNearby = (book.data?.nearby?.listingCount ?? 0) > 0;
  const listings = useWorkListings(workId, member !== null && hasNearby);

  if (book.isPending) {
    return (
      <div aria-busy="true" className="flex gap-6">
        <Skeleton variant="cover" className="w-44" />
        <Skeleton variant="text" lines={6} className="flex-1" />
      </div>
    );
  }
  if (book.isError) {
    return isApiError(book.error, "WORK_NOT_FOUND") ||
      isApiError(book.error, "VALIDATION_FAILED") ? (
      <EmptyState
        headingLevel="h1"
        title={t("book.notFoundHeading")}
        description={t("book.notFoundBody")}
      />
    ) : (
      <ErrorState
        headingLevel="h1"
        title={t("errorBoundary.heading")}
        description={t("errorBoundary.body")}
        requestId={isApiError(book.error) ? book.error.requestId : null}
        onRetry={() => void book.refetch()}
      />
    );
  }

  const { work, editions, nearby, wantedCount, myCopies, myWanted, taleStatus, affiliate } =
    book.data;
  return (
    <>
      <div className="flex flex-col gap-6 md:flex-row">
        <BookCover title={work.title} authors={work.authors} cover={work.cover} size="lg" eager />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <PageHeader
            title={work.title}
            {...(work.authors.length ? { subtitle: byline(work.authors) } : {})}
          />
          {work.firstPublishYear ? (
            <p className="text-ink-muted">
              {t("book.firstPublished", { year: work.firstPublishYear })}
            </p>
          ) : null}
          {member ? (
            <div className="flex flex-wrap gap-3">
              <AddToShelfButton
                work={work}
                addedVia="search"
                label={t("book.addToShelf")}
                size="md"
              />
              {myWanted ? (
                <Link
                  to={`/wanted/${myWanted.id}`}
                  className={buttonClasses("ghost", "md", "no-underline")}
                >
                  <ScrollText aria-hidden="true" className="size-4" />
                  {t("wanted.onList")}
                </Link>
              ) : (
                <AddWantedButton work={work} member={member} />
              )}
            </div>
          ) : null}
          {work.description ? (
            <section aria-labelledby="about-heading" className="flex flex-col gap-1">
              <h2 id="about-heading" className="font-display text-lg">
                {t("book.description")}
              </h2>
              <p className="whitespace-pre-line">{work.description}</p>
            </section>
          ) : null}
        </div>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <Card as="section" className="flex flex-col gap-2 p-4" aria-labelledby="nearby-heading">
          <h2 id="nearby-heading" className="font-display text-lg">
            {t("book.nearbyHeading")}
          </h2>
          {nearby === null ? (
            member ? (
              <p>{t("book.noNearby")}</p>
            ) : (
              <p>
                <Link to={`/login?next=${encodeURIComponent(`/b/${work.id}/${work.slug}`)}`}>
                  {t("book.nearbyNeedsLocation")}
                </Link>
              </p>
            )
          ) : nearby.listingCount === 0 ? (
            <p>{t("book.noNearby")}</p>
          ) : (
            <p className="flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden="true" />
              {nearby.listingCount === 1
                ? t("book.nearbyOne", { km: nearby.radiusKm })
                : t("book.nearbyCount", { count: nearby.listingCount, km: nearby.radiusKm })}
              {nearby.fromPriceCents !== null
                ? ` · ${t("book.nearbyFrom", { price: formatPrice(nearby.fromPriceCents) })}`
                : ""}
            </p>
          )}
          {listings.data && listings.data.items.length > 0 ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {listings.data.items.map((listing) => (
                <ListingCard key={listing.copyId} listing={listing} />
              ))}
            </ul>
          ) : null}
          {wantedCount > 0 ? (
            <p className="text-ink-muted text-sm">
              {t("book.wantedCount", { count: wantedCount })}
            </p>
          ) : null}
          {affiliate && affiliate.length > 0 ? <AffiliateLinks links={affiliate} /> : null}
        </Card>

        <TalePanel workId={work.id} status={taleStatus} canRequest={member !== null} />

        {myCopies && myCopies.length > 0 ? (
          <Card as="section" className="flex flex-col gap-2 p-4" aria-labelledby="mine-heading">
            <h2 id="mine-heading" className="font-display text-lg">
              {t("book.yourCopies")}
            </h2>
            <ul className="flex flex-col gap-1">
              {myCopies.map((copy) => (
                <li key={copy.id}>
                  <Link to={`/library/${copy.id}`}>
                    {copy.locationHint ?? t("copy.noLocation")} ·{" "}
                    {t(`availability.${copy.availability}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {editions.length > 0 ? (
          <Card
            as="section"
            className="flex flex-col gap-2 p-4 md:col-span-2"
            aria-labelledby="editions-heading"
          >
            <h2 id="editions-heading" className="font-display text-lg">
              {t("book.editions")}
            </h2>
            <ul className="flex flex-col gap-1">
              {editions.map((edition) => (
                <li key={edition.id} className="text-sm">
                  {[
                    edition.publisher,
                    edition.publishDate,
                    edition.isbn13 ? t("book.isbn", { isbn: edition.isbn13 }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </>
  );
}

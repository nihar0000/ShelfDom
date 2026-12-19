/** Listing card (SPEC.md §5.5, FR-LIST-03): cover, title, author, condition, price, distance, seller. */
import { Link } from "react-router";
import type { Listing } from "../../../shared/schemas/listings.ts";
import { t } from "../../i18n/t.ts";
import { byline, formatPrice } from "../../lib/format.ts";
import { BookCover } from "./book-cover.tsx";
import { ConditionBadge } from "./condition-badge.tsx";
import { DistanceTag } from "./distance-tag.tsx";
import { RatingStars } from "./rating-stars.tsx";

export function listingPrice(listing: Pick<Listing, "kind" | "priceCents">): string {
  return listing.kind === "open_to_offers" || listing.priceCents === null
    ? t("listing.openToOffers")
    : formatPrice(listing.priceCents);
}

export function ListingCard({ listing, footer }: { listing: Listing; footer?: React.ReactNode }) {
  const { work, seller } = listing;
  return (
    <li className="flex flex-col">
      <Link
        to={`/l/${listing.copyId}`}
        className="flex h-full flex-col gap-2 rounded-sm p-2 text-ink no-underline hover:bg-surface-2"
      >
        <BookCover
          title={work.title}
          authors={work.authors}
          cover={work.cover}
          size="md"
          className="mx-auto"
        />
        <span className="line-clamp-2 font-semibold">{work.title}</span>
        {work.authors.length > 0 ? (
          <span className="line-clamp-1 text-ink-muted text-sm">{byline(work.authors)}</span>
        ) : null}
        <span className="font-display text-lg">{listingPrice(listing)}</span>
        <span className="flex flex-wrap items-center gap-2">
          <ConditionBadge condition={listing.condition} />
          <DistanceTag km={listing.distanceKm} />
        </span>
        <span className="flex flex-col text-sm">
          <span>@{seller.handle}</span>
          <RatingStars average={seller.rating.average} count={seller.rating.count} />
        </span>
      </Link>
      {footer}
    </li>
  );
}

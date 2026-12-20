/** Structured data for public pages (SPEC.md §7.4, schema.org vocabulary). */
import type { Work } from "../../shared/schemas/books.ts";
import type { Listing } from "../../shared/schemas/listings.ts";
import type { UserPublic } from "../../shared/schemas/me.ts";

type JsonLd = Record<string, unknown>;

const CONTEXT = "https://schema.org";

function person(name: string): JsonLd {
  return { "@type": "Person", name };
}

/** `/`: the organization and the site search box. */
export function landingJsonLd(origin: string): JsonLd[] {
  return [
    {
      "@context": CONTEXT,
      "@type": "Organization",
      name: "Shelfdom",
      url: `${origin}/`,
      logo: `${origin}/icons/icon-512.png`,
    },
    {
      "@context": CONTEXT,
      "@type": "WebSite",
      name: "Shelfdom",
      url: `${origin}/`,
      potentialAction: {
        "@type": "SearchAction",
        target: `${origin}/explore?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
  ];
}

/** `/b/:workId/:slug`: `Book` (ISBN only when exactly one edition is known) and breadcrumbs. */
export function bookJsonLd(origin: string, work: Work, url: string, isbn: string | null): JsonLd[] {
  const book: JsonLd = {
    "@context": CONTEXT,
    "@type": "Book",
    name: work.title,
    url,
    author: work.authors.map(person),
  };
  if (work.cover) book.image = work.cover.large;
  if (isbn) book.isbn = isbn;
  return [
    book,
    {
      "@context": CONTEXT,
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Explore", item: `${origin}/explore` },
        { "@type": "ListItem", position: 2, name: work.title, item: url },
      ],
    },
  ];
}

/** `/l/:copyId`: `Product` + `Book`, with an `Offer` only for priced listings. */
export function listingJsonLd(listing: Listing, url: string): JsonLd[] {
  const item: JsonLd = {
    "@context": CONTEXT,
    "@type": ["Product", "Book"],
    name: listing.work.title,
    url,
    author: listing.work.authors.map(person),
  };
  if (listing.work.cover) item.image = listing.work.cover.large;
  if (listing.edition?.isbn13) item.isbn = listing.edition.isbn13;
  if (listing.kind === "for_sale" && listing.priceCents !== null) {
    item.offers = {
      "@type": "Offer",
      url,
      price: (listing.priceCents / 100).toFixed(2),
      priceCurrency: "CAD",
      availability: "https://schema.org/InStock",
      itemCondition:
        listing.condition === "new"
          ? "https://schema.org/NewCondition"
          : "https://schema.org/UsedCondition",
    };
  }
  return [item];
}

/** `/u/:handle`: only for public profiles (the caller decides). */
export function profileJsonLd(user: UserPublic, url: string): JsonLd[] {
  return [
    {
      "@context": CONTEXT,
      "@type": "ProfilePage",
      url,
      mainEntity: {
        "@type": "Person",
        name: user.displayName,
        alternateName: `@${user.handle}`,
        url,
      },
    },
  ];
}

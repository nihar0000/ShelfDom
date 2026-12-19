/**
 * `/explore` (SPEC.md §2.1, FR-LIST-01 to 03, FR-LIST-07): listings near the
 * member's FSA, or near a postal code a visitor enters. Filters live in the URL
 * so Back and shared links keep them.
 */

import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { RADIUS_OPTIONS_KM, type RadiusKm } from "../../shared/constants.ts";
import { COPY_CONDITION, type CopyCondition } from "../../shared/enums.ts";
import { toFsa } from "../../shared/geo/fsa.ts";
import { centsToInputValue, parseDollarsToCents } from "../../shared/money.ts";
import {
  LISTING_SORTS,
  LISTING_TYPES,
  type ListingSort,
  type ListingType,
} from "../../shared/schemas/listings.ts";
import { ListingCard } from "../components/domain/listing-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { Select } from "../components/ui/select.tsx";
import { type ListingFilters, useListings } from "../hooks/use-listings.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useSession } from "../hooks/use-session.ts";
import { type MessageKey, t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { conditionLabel } from "../lib/format.ts";

const SORT_LABEL: Record<ListingSort, MessageKey> = {
  nearest: "explore.sortNearest",
  newest: "explore.sortNewest",
  price: "explore.sortPrice",
};
const TYPE_LABEL: Record<ListingType, MessageKey> = {
  for_sale: "explore.typeSale",
  open_to_offers: "explore.typeOffers",
  free: "explore.typeFree",
};
const ANY = "any";

function oneOf<T extends string>(values: readonly T[], value: string | null): T | undefined {
  return values.find((v) => v === value);
}

/** Reads the filters from the URL, ignoring anything malformed. */
function readFilters(params: URLSearchParams, defaultRadius: RadiusKm): ListingFilters {
  const radius = Number(params.get("radiusKm"));
  const maxPrice = Number(params.get("maxPriceCents"));
  const fsa = params.get("fsa");
  const q = params.get("q")?.trim();
  const minCondition = oneOf(COPY_CONDITION, params.get("minCondition"));
  const type = oneOf(LISTING_TYPES, params.get("type"));
  return {
    sort: oneOf(LISTING_SORTS, params.get("sort")) ?? "nearest",
    radiusKm: RADIUS_OPTIONS_KM.find((km) => km === radius) ?? defaultRadius,
    ...(fsa && /^[A-Z]\d[A-Z]$/.test(fsa) ? { fsa } : {}),
    ...(q ? { q: q.slice(0, 100) } : {}),
    ...(minCondition ? { minCondition } : {}),
    ...(type ? { type } : {}),
    ...(Number.isInteger(maxPrice) && maxPrice > 0 ? { maxPriceCents: maxPrice } : {}),
  };
}

function PostalPrompt({ onSubmit }: { onSubmit: (fsa: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="flex max-w-md flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const fsa = toFsa(value);
        if (!fsa) setError(t("explore.postalInvalid"));
        else onSubmit(fsa);
      }}
    >
      <p>{t("explore.postalPrompt")}</p>
      <Field label={t("explore.postalLabel")} description={t("explore.postalHelp")} error={error}>
        {(control) => (
          <Input
            {...control}
            autoComplete="postal-code"
            maxLength={7}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </Field>
      <div>
        <Button type="submit">{t("explore.postalSubmit")}</Button>
      </div>
    </form>
  );
}

export function ExplorePage() {
  usePageTitle(t("explore.title"));
  const me = useSession().data;
  const member = me?.status === "active" ? me : null;
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params, member?.defaultRadiusKm ?? 25);
  const needsPostal = !member && !filters.fsa;
  const listings = useListings(filters, !needsPostal);
  const [maxPrice, setMaxPrice] = useState(
    filters.maxPriceCents ? centsToInputValue(filters.maxPriceCents) : "",
  );
  const [q, setQ] = useState(filters.q ?? "");

  const update = (patch: Record<string, string | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(patch))
          if (value === null || value === "") next.delete(key);
          else next.set(key, value);
        return next;
      },
      { replace: true },
    );

  const items = listings.data?.pages.flatMap((page) => page.items) ?? [];
  const radius = filters.radiusKm ?? 25;
  const wider = RADIUS_OPTIONS_KM.find((km) => km > radius);

  return (
    <>
      <meta
        name="description"
        content="Browse used books offered by readers near you. Make an offer and meet locally."
      />
      <PageHeader title={t("explore.title")} subtitle={t("explore.subtitle")} />
      {needsPostal || (listings.isError && isApiError(listings.error, "LOCATION_REQUIRED")) ? (
        <PostalPrompt onSubmit={(fsa) => update({ fsa })} />
      ) : (
        <div className="flex flex-col gap-6">
          <search aria-label={t("explore.filters")}>
            <form
              noValidate
              className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6"
              onSubmit={(event) => {
                event.preventDefault();
                const cents = maxPrice.trim() ? parseDollarsToCents(maxPrice) : null;
                update({
                  q: q.trim() || null,
                  maxPriceCents: cents === null ? null : String(cents),
                });
              }}
            >
              <div className="col-span-2 md:col-span-3 lg:col-span-2">
                <Field label={t("explore.searchLabel")}>
                  {(control) => (
                    <Input
                      {...control}
                      kind="search"
                      maxLength={100}
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Field label={t("explore.radius")}>
                {(control) => (
                  <Select
                    {...control}
                    value={String(radius)}
                    onValueChange={(value) => update({ radiusKm: value })}
                    options={RADIUS_OPTIONS_KM.map((km) => ({
                      value: String(km),
                      label: t("explore.radiusOption", { km }),
                    }))}
                  />
                )}
              </Field>
              <Field label={t("explore.sort")}>
                {(control) => (
                  <Select
                    {...control}
                    value={filters.sort}
                    onValueChange={(value) => update({ sort: value })}
                    options={LISTING_SORTS.map((value) => ({ value, label: t(SORT_LABEL[value]) }))}
                  />
                )}
              </Field>
              <Field label={t("explore.type")}>
                {(control) => (
                  <Select
                    {...control}
                    value={filters.type ?? ANY}
                    onValueChange={(value) => update({ type: value === ANY ? null : value })}
                    options={[
                      { value: ANY, label: t("explore.typeAll") },
                      ...LISTING_TYPES.map((value) => ({ value, label: t(TYPE_LABEL[value]) })),
                    ]}
                  />
                )}
              </Field>
              <Field label={t("explore.condition")}>
                {(control) => (
                  <Select
                    {...control}
                    value={filters.minCondition ?? ANY}
                    onValueChange={(value) =>
                      update({ minCondition: value === ANY ? null : value })
                    }
                    options={[
                      { value: ANY, label: t("explore.conditionAny") },
                      ...COPY_CONDITION.map((value: CopyCondition) => ({
                        value,
                        label: conditionLabel(value),
                      })),
                    ]}
                  />
                )}
              </Field>
              <Field label={t("explore.maxPrice")}>
                {(control) => (
                  <Input
                    {...control}
                    kind="numeric"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                  />
                )}
              </Field>
              <div className="flex items-end">
                <Button type="submit" variant="secondary">
                  {t("explore.apply")}
                </Button>
              </div>
            </form>
          </search>

          {listings.isPending ? (
            <ListSkeleton grid rows={8} />
          ) : listings.isError ? (
            <QueryError error={listings.error} onRetry={() => void listings.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState
              title={t("explore.emptyHeading", { km: radius })}
              description={t("explore.emptyBody")}
              action={
                <div className="flex flex-wrap justify-center gap-3">
                  {wider ? (
                    <Button variant="secondary" onClick={() => update({ radiusKm: String(wider) })}>
                      {t("explore.widen", { km: wider })}
                    </Button>
                  ) : null}
                  <Link
                    to={member ? "/wanted" : "/login?next=%2Fwanted"}
                    className={buttonClasses("ghost", "md", "no-underline")}
                  >
                    {t("explore.addWanted")}
                  </Link>
                </div>
              }
            />
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {items.map((listing) => (
                  <ListingCard key={listing.copyId} listing={listing} />
                ))}
              </ul>
              <PaginationSentinel
                hasMore={listings.hasNextPage}
                loading={listings.isFetchingNextPage}
                onLoadMore={() => void listings.fetchNextPage()}
                loadMoreLabel={t("explore.loadMore")}
                loadingLabel={t("explore.loadingMore")}
                endLabel={t("explore.end")}
              />
            </>
          )}
        </div>
      )}
    </>
  );
}

/** `/wanted` (SPEC.md §2.1, FR-WANT-01 to 03): the member's quest list with match counts. */
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { WANTED_MAX_ACTIVE } from "../../shared/constants.ts";
import { BookCover } from "../components/domain/book-cover.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useWantedList } from "../hooks/use-wanted.ts";
import { t } from "../i18n/t.ts";
import { byline, formatPrice } from "../lib/format.ts";

export function WantedPage() {
  usePageTitle(t("wanted.title"));
  const wanted = useWantedList();
  const items = wanted.data?.items ?? [];
  const find = (
    <Link to="/check" className={buttonClasses("primary", "md", "no-underline")}>
      {t("wanted.find")}
    </Link>
  );
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader
        title={t("wanted.title")}
        subtitle={t("wanted.subtitle")}
        action={items.length > 0 && items.length < WANTED_MAX_ACTIVE ? find : undefined}
      />
      {wanted.isPending ? (
        <ListSkeleton />
      ) : wanted.isError ? (
        <QueryError error={wanted.error} onRetry={() => void wanted.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t("wanted.emptyHeading")}
          description={t("wanted.emptyBody")}
          action={find}
        />
      ) : (
        <>
          {items.length >= WANTED_MAX_ACTIVE ? (
            <p role="status" className="mb-4">
              {t("wanted.limit", { max: WANTED_MAX_ACTIVE })}
            </p>
          ) : null}
          <ul className="flex flex-col divide-y divide-border border border-border bg-surface">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  to={`/wanted/${item.id}`}
                  className="flex items-center gap-3 p-3 text-ink no-underline hover:bg-surface-2"
                >
                  <BookCover
                    title={item.work.title}
                    authors={item.work.authors}
                    cover={item.work.cover}
                    size="sm"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="line-clamp-1 font-semibold">{item.work.title}</span>
                    {item.work.authors.length > 0 ? (
                      <span className="line-clamp-1 text-ink-muted text-sm">
                        {byline(item.work.authors)}
                      </span>
                    ) : null}
                    <span className="text-sm">
                      {item.maxPriceCents === null
                        ? t("wanted.anyPrice")
                        : t("wanted.upTo", { price: formatPrice(item.maxPriceCents) })}
                      {" · "}
                      {t("wanted.within", { km: item.radiusKm })}
                    </span>
                  </span>
                  {item.matchCount > 0 ? (
                    <Badge tone="success">
                      {t("wanted.matchCount", { count: item.matchCount })}
                    </Badge>
                  ) : null}
                  <ChevronRight aria-hidden="true" className="size-5 text-ink-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

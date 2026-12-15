/**
 * `/add` (SPEC.md §2.1, FR-BAR, FR-CAT-06/07, J3): add a book by search or by
 * barcode / manual ISBN. `?tab=barcode` opens the barcode tab; `?q=` prefills search.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { BOOK_QUERY_MIN, type BookSearchResult, type Work } from "../../shared/schemas/books.ts";
import { AddToShelfButton } from "../components/domain/add-to-shelf-button.tsx";
import { BarcodeScanner } from "../components/domain/barcode-scanner.tsx";
import { BookCard } from "../components/domain/book-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { Tabs } from "../components/ui/tabs.tsx";
import { useBookSearch, useIsbnLookup } from "../hooks/use-books.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";

export function SearchResults({
  q,
  renderAction,
}: {
  q: string;
  renderAction: (work: BookSearchResult) => React.ReactNode;
}) {
  const search = useBookSearch(q);
  if (q.trim().length < BOOK_QUERY_MIN)
    return <p className="text-ink-muted">{t("add.searchHint")}</p>;
  if (search.isPending) {
    return (
      <div aria-busy="true">
        <Skeleton variant="text" lines={5} />
      </div>
    );
  }
  if (search.isError) {
    return (
      <p role="alert" className="text-danger">
        {isApiError(search.error) ? search.error.message : t("errors.INTERNAL")}
      </p>
    );
  }
  if (search.data.items.length === 0) {
    return (
      <EmptyState
        title={t("add.noResults", { q: q.trim() })}
        description=""
        action={<Link to="/add?tab=barcode">{t("add.tryBarcode")}</Link>}
      />
    );
  }
  return (
    <>
      <p role="status" className="sr-only">
        {t("add.resultsCount", { count: search.data.items.length })}
      </p>
      <ul className="flex flex-col gap-2">
        {search.data.items.map((work) => (
          <BookCard
            key={work.id}
            work={work}
            ownedByMe={work.ownedByMe}
            action={renderAction(work)}
          />
        ))}
      </ul>
    </>
  );
}

export function IsbnResult({
  isbn13,
  renderAction,
  renderResult,
}: {
  isbn13: string;
  renderAction: (work: Work, editionId: string) => React.ReactNode;
  /** Replaces the default book card (used by "Do I own it?"). */
  renderResult?: (work: Work, editionId: string) => React.ReactNode;
}) {
  const lookup = useIsbnLookup(isbn13);
  if (lookup.isPending) {
    return (
      <p role="status" aria-busy="true">
        {t("barcode.looking")}
      </p>
    );
  }
  if (lookup.isError) {
    return (
      <p role="alert" className="text-danger">
        {isApiError(lookup.error, "BOOK_NOT_FOUND")
          ? t("barcode.notFound")
          : isApiError(lookup.error)
            ? lookup.error.message
            : t("errors.INTERNAL")}
      </p>
    );
  }
  const { work, edition } = lookup.data;
  const shown = { ...work, cover: edition.cover ?? work.cover };
  if (renderResult) return <>{renderResult(shown, edition.id)}</>;
  return (
    <ul>
      <BookCard work={shown} action={renderAction(work, edition.id)} />
    </ul>
  );
}

export function AddPage() {
  usePageTitle(t("add.title"));
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "barcode" ? "barcode" : "search";
  const [q, setQ] = useState(params.get("q") ?? "");
  const [isbn, setIsbn] = useState<string | null>(null);

  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("add.title")} />
      <Tabs
        label={t("add.title")}
        value={tab}
        onValueChange={(value) =>
          setParams(value === "barcode" ? { tab: "barcode" } : {}, { replace: true })
        }
        className="max-w-2xl"
        items={[
          {
            value: "search",
            label: t("add.tabSearch"),
            content: (
              <div className="flex flex-col gap-4 pt-4">
                <Field label={t("add.searchLabel")}>
                  {(control) => (
                    <Input
                      {...control}
                      kind="search"
                      maxLength={100}
                      value={q}
                      onChange={(event) => setQ(event.target.value)}
                    />
                  )}
                </Field>
                <SearchResults
                  q={q}
                  renderAction={(work) => <AddToShelfButton work={work} addedVia="search" />}
                />
              </div>
            ),
          },
          {
            value: "barcode",
            label: t("add.tabBarcode"),
            content: (
              <div className="flex flex-col gap-6 pt-4">
                <BarcodeScanner onIsbn={setIsbn} />
                {isbn ? (
                  <IsbnResult
                    isbn13={isbn}
                    renderAction={(work, editionId) => (
                      <AddToShelfButton work={work} editionId={editionId} addedVia="barcode" />
                    )}
                  />
                ) : null}
              </div>
            ),
          },
        ]}
      />
    </>
  );
}

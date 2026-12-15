/**
 * `/library` (SPEC.md FR-LIB-01): grid or list, filters, search within the
 * member's books, sorting and 30 books per page with infinite scroll.
 */
import { LayoutGrid, List, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { CopyAvailability, CopyVisibility } from "../../shared/enums.ts";
import { COPY_AVAILABILITY, COPY_VISIBILITY } from "../../shared/enums.ts";
import type { LibrarySort } from "../../shared/schemas/library.ts";
import { CopyCard } from "../components/domain/copy-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { ErrorState } from "../components/ui/error-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { IconButton } from "../components/ui/icon-button.tsx";
import { Input } from "../components/ui/input.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { Select } from "../components/ui/select.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { type LibraryFilters, useLibrary } from "../hooks/use-library.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { cn } from "../lib/cn.ts";
import { visibilityLabel } from "../lib/format.ts";

const VIEW_KEY = "sd_library_view";
const ALL = "all";
const SEARCH_DEBOUNCE_MS = 300;
const SKELETON_KEYS = Array.from({ length: 12 }, (_, n) => `cover-${n}`);

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function LibraryPage() {
  usePageTitle(t("library.title"));
  const [layout, setLayout] = useState<"grid" | "list">(() =>
    localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid",
  );
  const [sort, setSort] = useState<LibrarySort>("recent");
  const [visibility, setVisibility] = useState<CopyVisibility | typeof ALL>(ALL);
  const [availability, setAvailability] = useState<CopyAvailability | typeof ALL>(ALL);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), SEARCH_DEBOUNCE_MS);

  const filters: LibraryFilters = {
    sort,
    ...(q ? { q } : {}),
    ...(visibility !== ALL ? { visibility } : {}),
    ...(availability !== ALL ? { availability } : {}),
  };
  const library = useLibrary(filters);
  const filtered = Boolean(q) || visibility !== ALL || availability !== ALL;
  const copies = library.data?.pages.flatMap((page) => page.items) ?? [];

  const chooseLayout = (next: "grid" | "list") => {
    setLayout(next);
    localStorage.setItem(VIEW_KEY, next);
  };

  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader
        title={t("library.title")}
        action={
          <Link to="/add" className={buttonClasses("primary", "md", "no-underline")}>
            <Plus className="size-5" aria-hidden="true" />
            {t("library.addBook")}
          </Link>
        }
      />
      <section
        aria-label={t("library.filters")}
        className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field label={t("library.searchLabel")}>
          {(control) => (
            <Input
              {...control}
              kind="search"
              value={search}
              maxLength={100}
              onChange={(event) => setSearch(event.target.value)}
            />
          )}
        </Field>
        <Field label={t("library.sortLabel")}>
          {(control) => (
            <Select
              {...control}
              value={sort}
              onValueChange={(value) => setSort(value as LibrarySort)}
              options={[
                { value: "recent", label: t("library.sortRecent") },
                { value: "title", label: t("library.sortTitle") },
                { value: "author", label: t("library.sortAuthor") },
                { value: "rarity", label: t("library.sortRarity") },
              ]}
            />
          )}
        </Field>
        <Field label={t("library.visibilityLabel")}>
          {(control) => (
            <Select
              {...control}
              value={visibility}
              onValueChange={(value) => setVisibility(value as CopyVisibility | typeof ALL)}
              options={[
                { value: ALL, label: t("library.all") },
                ...COPY_VISIBILITY.map((value) => ({ value, label: visibilityLabel(value) })),
              ]}
            />
          )}
        </Field>
        <Field label={t("library.availabilityLabel")}>
          {(control) => (
            <Select
              {...control}
              value={availability}
              onValueChange={(value) => setAvailability(value as CopyAvailability | typeof ALL)}
              options={[
                { value: ALL, label: t("library.all") },
                ...COPY_AVAILABILITY.filter((value) => value !== "removed").map((value) => ({
                  value,
                  label: t(`availability.${value}`),
                })),
              ]}
            />
          )}
        </Field>
      </section>
      <fieldset className="mb-4 flex justify-end gap-1">
        <legend className="sr-only">{t("library.viewLabel")}</legend>
        <IconButton
          label={t("library.grid")}
          icon={<LayoutGrid className="size-5" />}
          aria-pressed={layout === "grid"}
          variant={layout === "grid" ? "secondary" : "ghost"}
          onClick={() => chooseLayout("grid")}
        />
        <IconButton
          label={t("library.list")}
          icon={<List className="size-5" />}
          aria-pressed={layout === "list"}
          variant={layout === "list" ? "secondary" : "ghost"}
          onClick={() => chooseLayout("list")}
        />
      </fieldset>

      {library.isPending ? (
        <div aria-busy="true" className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} variant="cover" />
          ))}
        </div>
      ) : library.isError ? (
        <ErrorState
          title={t("library.errorHeading")}
          description={isApiError(library.error) ? library.error.message : t("errors.INTERNAL")}
          requestId={isApiError(library.error) ? library.error.requestId : null}
          onRetry={() => void library.refetch()}
        />
      ) : copies.length === 0 ? (
        filtered ? (
          <EmptyState
            title={t("library.emptyFilteredHeading")}
            description={t("library.emptyFilteredBody")}
          />
        ) : (
          <EmptyState
            title={t("library.emptyHeading")}
            description={t("library.emptyBody")}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
                  {t("library.scanShelf")}
                </Link>
                <Link
                  to="/add?tab=barcode"
                  className={buttonClasses("secondary", "md", "no-underline")}
                >
                  {t("library.addByBarcode")}
                </Link>
              </div>
            }
          />
        )
      ) : (
        <>
          <ul
            aria-label={t("library.title")}
            className={cn(
              layout === "grid"
                ? "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
                : "flex flex-col",
            )}
          >
            {copies.map((copy) => (
              <CopyCard key={copy.id} copy={copy} layout={layout} />
            ))}
          </ul>
          <PaginationSentinel
            hasMore={library.hasNextPage}
            loading={library.isFetchingNextPage}
            onLoadMore={() => void library.fetchNextPage()}
            loadMoreLabel={t("library.loadMore")}
            loadingLabel={t("library.loadingMore")}
            {...(copies.length > 30 ? { endLabel: t("library.end") } : {})}
          />
        </>
      )}
    </>
  );
}

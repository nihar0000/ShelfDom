/**
 * `/scan/:scanId` (SPEC.md FR-SCAN-08 to FR-SCAN-12, E-2.2 to E-2.5, E-2.8,
 * E-2.11, E-2.12): items appear as they resolve; matched books start ticked,
 * doubtful, unmatched and duplicate ones unticked; **Search manually** picks a
 * different book; confirming adds the ticked books in one request.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { SCAN_MAX_ITEMS } from "../../shared/constants.ts";
import type { Work } from "../../shared/schemas/books.ts";
import type { Scan, ScanItem } from "../../shared/schemas/scans.ts";
import { BookCard } from "../components/domain/book-card.tsx";
import { ScanReviewItem } from "../components/domain/scan-review-item.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { ErrorState } from "../components/ui/error-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { useBookSearch } from "../hooks/use-books.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useConfirmScan, useScan } from "../hooks/use-scans.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";

/** FR-SCAN-10 defaults: only confident, non-duplicate matches start ticked. */
export function defaultChecked(item: ScanItem): boolean {
  return item.status === "matched" && !item.isDuplicate;
}

function ScanTips() {
  return (
    <section aria-labelledby="tips-heading" className="flex flex-col gap-2">
      <h2 id="tips-heading" className="font-display text-lg">
        {t("scan.tipsHeading")}
      </h2>
      <ul className="list-disc pl-6">
        <li>{t("scan.tipLight")}</li>
        <li>{t("scan.tipDistance")}</li>
        <li>{t("scan.tipAngle")}</li>
      </ul>
    </section>
  );
}

function ManualSearch({
  item,
  onChoose,
  onClose,
}: {
  item: ScanItem;
  onChoose: (work: Work) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState(item.rawAuthor ? `${item.rawTitle} ${item.rawAuthor}` : item.rawTitle);
  const [submitted, setSubmitted] = useState(q);
  const search = useBookSearch(submitted);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title={t("scanReview.searchTitle")}>
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted(q);
          }}
        >
          <Field label={t("add.searchLabel")} className="flex-1">
            {(control) => (
              <Input {...control} kind="search" value={q} onChange={(e) => setQ(e.target.value)} />
            )}
          </Field>
          <Button type="submit">{t("search.submit")}</Button>
        </form>
        <div className="mt-4 max-h-[50vh] overflow-y-auto" aria-busy={search.isFetching}>
          {search.isFetching ? <Skeleton variant="text" lines={4} /> : null}
          {search.error ? (
            <p role="alert" className="text-danger">
              {isApiError(search.error) ? search.error.message : t("errors.INTERNAL")}
            </p>
          ) : null}
          {search.data && search.data.items.length === 0 ? (
            <p>{t("add.noResults", { q: submitted })}</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {search.data?.items.map((work) => (
              <BookCard
                key={work.id}
                work={work}
                ownedByMe={work.ownedByMe}
                action={
                  <Button size="sm" onClick={() => onChoose(work)}>
                    {t("scanReview.choose")}
                  </Button>
                }
              />
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Review({ scan }: { scan: Scan }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const confirm = useConfirmScan(scan.id);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [chosen, setChosen] = useState<Record<string, Work>>({});
  const [searching, setSearching] = useState<ScanItem | null>(null);
  const seen = useRef(new Set<string>());

  // Apply defaults once per item, when it first resolves; later polls keep the member's choice.
  useEffect(() => {
    const updates: Record<string, boolean> = {};
    for (const item of scan.items) {
      if (item.status !== "pending" && !seen.current.has(item.id)) {
        seen.current.add(item.id);
        updates[item.id] = defaultChecked(item);
      }
    }
    if (Object.keys(updates).length > 0) setChecked((current) => ({ ...current, ...updates }));
  }, [scan.items]);

  const resolving = scan.status === "resolving" || scan.status === "extracting";
  const selectable = scan.items.filter((item) => chosen[item.id] || item.match);
  const selectedCount = selectable.filter((item) => checked[item.id]).length;

  const submit = () => {
    confirm.mutate(
      {
        items: scan.items.map((item) => {
          const work = chosen[item.id];
          const add = Boolean(checked[item.id]) && Boolean(work ?? item.match);
          return {
            itemId: item.id,
            action: add ? ("add" as const) : ("skip" as const),
            ...(add && work ? { workId: work.id } : {}),
          };
        }),
      },
      {
        onSuccess: (result) => {
          toast({ title: t("scanReview.confirmed", { count: result.created }), tone: "success" });
          navigate("/library");
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-4 pb-24">
      <p role="status" aria-live="polite" className="text-ink">
        {resolving
          ? t("scanReview.progress", { done: scan.resolvedCount, total: scan.detectedCount })
          : t("scanReview.done", { n: scan.detectedCount })}
      </p>
      {scan.detectedCount >= SCAN_MAX_ITEMS ? (
        <p className="rounded-md border border-info p-3">{t("scanReview.truncated")}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={resolving}
          onClick={() =>
            setChecked(
              Object.fromEntries(
                scan.items.map((item) => [
                  item.id,
                  Boolean(chosen[item.id]) || defaultChecked(item),
                ]),
              ),
            )
          }
        >
          {t("scanReview.selectAll")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setChecked({})}>
          {t("scanReview.selectNone")}
        </Button>
      </div>
      <ul aria-label={t("scanReview.title")} className="flex flex-col">
        {scan.items.map((item) => (
          <ScanReviewItem
            key={item.id}
            item={item}
            chosen={chosen[item.id] ?? null}
            checked={Boolean(checked[item.id])}
            onCheckedChange={(value) => setChecked((current) => ({ ...current, [item.id]: value }))}
            onSearch={() => setSearching(item)}
            disabled={confirm.isPending}
          />
        ))}
      </ul>
      {confirm.error ? (
        <p role="alert" className="font-medium text-danger">
          {isApiError(confirm.error) ? confirm.error.message : t("errors.INTERNAL")}
        </p>
      ) : null}
      <div className="fixed inset-x-0 bottom-16 z-(--z-sticky) border-border border-t bg-surface p-3 lg:bottom-0">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <span className="text-ink-muted text-sm">
            {t("scanReview.selected", { count: selectedCount })}
          </span>
          <Button
            onClick={submit}
            disabled={resolving || selectedCount === 0}
            loading={confirm.isPending}
            loadingText={t("common.saving")}
          >
            {selectedCount === 0
              ? t("scanReview.confirmNone")
              : selectedCount === 1
                ? t("scanReview.confirmOne")
                : t("scanReview.confirm", { count: selectedCount })}
          </Button>
        </div>
      </div>
      {searching ? (
        <ManualSearch
          item={searching}
          onClose={() => setSearching(null)}
          onChoose={(work) => {
            setChosen((current) => ({ ...current, [searching.id]: work }));
            setChecked((current) => ({ ...current, [searching.id]: true }));
            setSearching(null);
          }}
        />
      ) : null}
    </div>
  );
}

export function ScanReviewPage() {
  usePageTitle(t("scanReview.title"));
  const { scanId = "" } = useParams();
  const scan = useScan(scanId);

  let body: React.ReactNode;
  if (scan.isPending) {
    body = (
      <div aria-busy="true">
        <Skeleton variant="text" lines={6} />
      </div>
    );
  } else if (scan.isError) {
    body = isApiError(scan.error, "NOT_FOUND") ? (
      <EmptyState title={t("scanReview.notFoundHeading")} description="" />
    ) : (
      <ErrorState
        title={t("errorBoundary.heading")}
        description={t("errorBoundary.body")}
        requestId={isApiError(scan.error) ? scan.error.requestId : null}
        onRetry={() => void scan.refetch()}
      />
    );
  } else if (scan.data.status === "confirmed") {
    body = (
      <EmptyState
        title={t("scanReview.alreadyConfirmed")}
        description=""
        action={
          <Link to="/library" className={buttonClasses("primary", "md", "no-underline")}>
            {t("scanReview.viewLibrary")}
          </Link>
        }
      />
    );
  } else if (scan.data.status === "failed" || scan.data.status === "expired") {
    const failed = scan.data.status === "failed";
    body = (
      <EmptyState
        title={failed ? t("scanReview.failedHeading") : t("scanReview.expiredHeading")}
        description={failed ? t("scanReview.failedBody") : t("scanReview.expiredBody")}
        action={
          <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
            {t("home.scanShelf")}
          </Link>
        }
      />
    );
  } else if (scan.data.status === "ready" && scan.data.detectedCount === 0) {
    body = (
      <div className="flex flex-col gap-6">
        <EmptyState
          title={t("scanReview.zeroHeading")}
          description={t("scanReview.zeroBody")}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
                {t("home.scanShelf")}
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
        <ScanTips />
      </div>
    );
  } else {
    body = <Review scan={scan.data} />;
  }

  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader
        title={t("scanReview.title")}
        {...(scan.data ? { subtitle: scan.data.shelfLabel } : {})}
      />
      {body}
    </>
  );
}

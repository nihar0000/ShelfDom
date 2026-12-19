/**
 * `/home` (SPEC.md §5.6): the scan prompt, unfinished scans (E-2.12) and the
 * most recently added books, plus "Wanted from your shelf" (FR-DEM-03). First
 * visit shows the welcome empty state.
 */
import { Camera } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { formatDisplayDate } from "../../shared/dates.ts";
import { COPY_CONDITION, type CopyCondition } from "../../shared/enums.ts";
import type { WantedFromShelf } from "../../shared/schemas/listings.ts";
import { BookCover } from "../components/domain/book-cover.tsx";
import { CopyCard } from "../components/domain/copy-card.tsx";
import { DemandMeter } from "../components/domain/demand-meter.tsx";
import { requestPushPrompt } from "../components/domain/push-prompt.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Select } from "../components/ui/select.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { useLibrary, usePatchCopy, useWantedFromShelf } from "../hooks/use-library.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useUnfinishedScans } from "../hooks/use-scans.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { conditionLabel } from "../lib/format.ts";

const RECENT_COUNT = 6;
const SKELETON_KEYS = Array.from({ length: RECENT_COUNT }, (_, n) => `recent-${n}`);

function SectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3">
      <p>{t("home.sectionError")}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t("common.tryAgain")}
      </Button>
    </div>
  );
}

const shelfIllustration = (
  <svg
    aria-hidden="true"
    viewBox="0 0 64 64"
    className="size-20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
  >
    <path d="M6 54h52M6 34h52M10 54V34M54 54V34" />
    <path d="M14 34V22M19 34V18M24 34V24" />
    <path d="M40 22l4-6 4 6M44 16v18" />
  </svg>
);

type ShelfDemand = WantedFromShelf["items"][number];

/** FR-DEM-03: a private copy opens to offers in one tap, asking for condition if unset. */
function WantedRow({ item }: { item: ShelfDemand }) {
  const { copy, demand } = item;
  const { toast } = useToast();
  const patch = usePatchCopy(copy.id);
  const [asking, setAsking] = useState(false);
  const [condition, setCondition] = useState<CopyCondition | "">("");
  const open = (value: CopyCondition) =>
    patch.mutate(
      { visibility: "open_to_offers", ...(copy.condition ? {} : { condition: value }) },
      {
        onSuccess: () => {
          setAsking(false);
          toast({ title: t("demand.listed"), tone: "success" });
          requestPushPrompt();
        },
        onError: (error) =>
          toast({
            title: isApiError(error) ? error.message : t("errorBoundary.body"),
            tone: "error",
          }),
      },
    );
  return (
    <li className="flex items-center gap-3 border-border border-b py-2 last:border-b-0">
      <BookCover
        title={copy.work.title}
        authors={copy.work.authors}
        cover={copy.work.cover}
        size="sm"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link to={`/library/${copy.id}`} className="line-clamp-1 font-semibold">
          {copy.work.title}
        </Link>
        <DemandMeter level={demand.level} wantedNearby={demand.wantedNearby} />
      </div>
      {copy.visibility === "private" ? (
        <Button
          variant="secondary"
          size="sm"
          loading={patch.isPending && !asking}
          onClick={() => (copy.condition ? open(copy.condition) : setAsking(true))}
        >
          {t("demand.openToOffers")}
        </Button>
      ) : null}
      {asking ? (
        <Dialog open onOpenChange={setAsking}>
          <DialogContent title={t("demand.conditionPrompt")} description={copy.work.title}>
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (condition) open(condition);
              }}
            >
              <Field label={t("copy.conditionLabel")} required>
                {(control) => (
                  <Select
                    {...control}
                    value={condition}
                    placeholder={t("demand.conditionPrompt")}
                    onValueChange={(value) => setCondition(value as CopyCondition)}
                    options={COPY_CONDITION.map((value) => ({
                      value,
                      label: conditionLabel(value),
                    }))}
                  />
                )}
              </Field>
              <div className="flex justify-end gap-3">
                <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                  {t("copy.cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={!condition}
                  loading={patch.isPending}
                  loadingText={t("common.saving")}
                >
                  {t("demand.openToOffers")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </li>
  );
}

function WantedFromShelfSection() {
  const wanted = useWantedFromShelf();
  if (wanted.isPending || (wanted.isSuccess && wanted.data.items.length === 0)) return null;
  return (
    <section aria-labelledby="wanted-shelf-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="wanted-shelf-heading" className="font-display text-xl">
          {t("demand.wantedFromShelfHeading")}
        </h2>
        <p className="text-ink-muted">{t("demand.wantedFromShelfBody")}</p>
      </div>
      {wanted.isError ? (
        <SectionError onRetry={() => void wanted.refetch()} />
      ) : (
        <Card as="div" className="px-4 py-2">
          <ul>
            {wanted.data.items.map((item) => (
              <WantedRow key={item.copy.id} item={item} />
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

export function HomePage() {
  usePageTitle(t("home.title"));
  const library = useLibrary({ sort: "recent" });
  const scans = useUnfinishedScans();
  const recent = library.data?.pages[0]?.items.slice(0, RECENT_COUNT) ?? [];
  const unfinished = scans.data?.items ?? [];
  const firstVisit =
    library.isSuccess && scans.isSuccess && recent.length === 0 && unfinished.length === 0;

  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("home.title")} />
      {firstVisit ? (
        <EmptyState
          title={t("home.welcomeHeading")}
          description={t("home.welcomeBody")}
          illustration={shelfIllustration}
          action={
            <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
              {t("home.scanFirst")}
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-8">
          <Card
            as="section"
            featured
            className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <h2 className="font-display text-xl">{t("home.scanPromptHeading")}</h2>
              <p className="text-ink-muted">{t("home.scanPromptBody")}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
                <Camera className="size-5" aria-hidden="true" />
                {t("home.scanShelf")}
              </Link>
              <Link to="/check" className={buttonClasses("secondary", "md", "no-underline")}>
                {t("home.checkLink")}
              </Link>
            </div>
          </Card>

          {scans.isError ? (
            <SectionError onRetry={() => void scans.refetch()} />
          ) : unfinished.length > 0 ? (
            <section aria-labelledby="unfinished-heading" className="flex flex-col gap-3">
              <h2 id="unfinished-heading" className="font-display text-xl">
                {t("home.unfinishedHeading")}
              </h2>
              <ul className="flex flex-col gap-2">
                {unfinished.slice(0, 3).map((scan) => (
                  <Card
                    as="li"
                    key={scan.id}
                    className="flex items-center justify-between gap-3 p-3"
                  >
                    <span>
                      <span className="font-semibold">{scan.shelfLabel}</span>
                      <span className="text-ink-muted text-sm">
                        {" · "}
                        {t("scans.detected", { count: scan.detectedCount })} ·{" "}
                        {formatDisplayDate(Date.parse(scan.createdAt), Date.now())}
                      </span>
                    </span>
                    <Link
                      to={`/scan/${scan.id}`}
                      className={buttonClasses("secondary", "sm", "no-underline")}
                    >
                      {t("scans.resume")}
                    </Link>
                  </Card>
                ))}
              </ul>
              {unfinished.length > 3 ? <Link to="/scans">{t("home.unfinishedMore")}</Link> : null}
            </section>
          ) : null}

          <WantedFromShelfSection />

          <section aria-labelledby="recent-heading" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="recent-heading" className="font-display text-xl">
                {t("home.recentHeading")}
              </h2>
              <Link to="/library">{t("home.viewLibrary")}</Link>
            </div>
            {library.isPending ? (
              <div aria-busy="true" className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {SKELETON_KEYS.map((key) => (
                  <Skeleton key={key} variant="cover" />
                ))}
              </div>
            ) : library.isError ? (
              <SectionError onRetry={() => void library.refetch()} />
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {recent.map((copy) => (
                  <CopyCard key={copy.id} copy={copy} layout="grid" />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}

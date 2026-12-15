/**
 * `/home` (SPEC.md §5.6): the scan prompt, unfinished scans (E-2.12) and the
 * most recently added books. First visit shows the welcome empty state.
 * Marketplace sections join the dashboard in M4.
 */
import { Camera } from "lucide-react";
import { Link } from "react-router";
import { formatDisplayDate } from "../../shared/dates.ts";
import { CopyCard } from "../components/domain/copy-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { useLibrary } from "../hooks/use-library.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useUnfinishedScans } from "../hooks/use-scans.ts";
import { t } from "../i18n/t.ts";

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

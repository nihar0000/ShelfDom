/**
 * `/home` (SPEC.md §5.6). M2 ships the first-visit empty state; the dashboard
 * sections arrive with the features behind them (M3 onward).
 */
import { Link } from "react-router";
import { PageHeader } from "../components/layout/page-header.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

export function HomePage() {
  usePageTitle(t("home.title"));
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("home.title")} />
      <EmptyState
        title={t("home.welcomeHeading")}
        description={t("home.welcomeBody")}
        illustration={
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
        }
        action={
          <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
            {t("home.scanFirst")}
          </Link>
        }
      />
    </>
  );
}

import { Link } from "react-router";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

/** Fallback for unknown routes and admin routes for non-admins (§2.1 rule 4). */
export function NotFoundPage() {
  usePageTitle(t("notFound.title"));
  return (
    <div className="px-4">
      <meta name="robots" content="noindex" />
      <EmptyState
        headingLevel="h1"
        title={t("notFound.heading")}
        description={t("notFound.body")}
        illustration={
          <svg
            aria-hidden="true"
            viewBox="0 0 64 64"
            className="size-20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M8 54h48M14 54V22l6-4 6 4v32M30 54V14l6-4 6 4v40M46 54V26l4-3 4 3v28" />
            <path d="M20 30v6M36 22v6M50 34v6" strokeLinecap="round" />
          </svg>
        }
        action={
          <Link to="/" className={buttonClasses("primary", "md", "no-underline")}>
            {t("common.goHome")}
          </Link>
        }
      />
    </div>
  );
}

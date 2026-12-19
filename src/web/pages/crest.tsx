/** `/crest` (SPEC.md §2.1, J8, FR-CREST-03 to 08). */
import { Link, useOutletContext } from "react-router";
import type { Me } from "../../shared/schemas/me.ts";
import { CrestCard } from "../components/domain/crest-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { QueryError } from "../components/layout/page-states.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { useCrest } from "../hooks/use-crest.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

export function CrestPage() {
  usePageTitle(t("crest.title"));
  const me = useOutletContext<Me>();
  const crest = useCrest();
  let body: React.ReactNode;
  if (crest.isPending) body = <Skeleton variant="text" lines={6} />;
  else if (crest.isError)
    body = <QueryError error={crest.error} onRetry={() => void crest.refetch()} />;
  else if (crest.data.score === null || crest.data.tier === null)
    body = (
      <EmptyState
        title={t("crest.needMoreHeading")}
        description={`${t("crest.needMore", { count: crest.data.worksNeeded })} ${t("crest.needMoreHint")}`}
        action={
          <Link to="/scan" className={buttonClasses("primary", "md", "no-underline")}>
            {t("crest.scan")}
          </Link>
        }
      />
    );
  else
    body = (
      <CrestCard
        crest={{ ...crest.data, score: crest.data.score, tier: crest.data.tier }}
        handle={me.handle ?? ""}
        crestSeed={me.avatar.crestSeed}
      />
    );
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("crest.title")} subtitle={t("crest.subtitle")} />
      {body}
    </>
  );
}

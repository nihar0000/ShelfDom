import { WifiOff } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

/** `/offline`: the service worker's fallback page (§2.1, FR-PWA-02). */
export function OfflinePage() {
  usePageTitle(t("offline.title"));
  return (
    <div className="px-4">
      <meta name="robots" content="noindex" />
      <EmptyState
        headingLevel="h1"
        title={t("offline.heading")}
        description={t("offline.body")}
        illustration={<WifiOff className="size-16" strokeWidth={1.5} />}
        action={<Button onClick={() => window.location.reload()}>{t("common.tryAgain")}</Button>}
      />
    </div>
  );
}

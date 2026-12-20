/** FR-PWA-01: "Install Shelfdom" card in the member shell, when the browser allows it. */
import { Download } from "lucide-react";
import { useInstallPrompt } from "../../hooks/use-install-prompt.ts";
import { t } from "../../i18n/t.ts";
import { Button } from "../ui/button.tsx";

export function InstallPrompt() {
  const prompt = useInstallPrompt();
  if (!prompt.canInstall) return null;
  return (
    <section
      aria-labelledby="install-heading"
      className="mx-4 mt-4 flex flex-col gap-3 rounded-md border border-border bg-surface-2 p-4 sm:flex-row sm:items-center"
    >
      <Download className="size-6 shrink-0 text-primary" aria-hidden="true" />
      <div className="flex-1">
        <h2 id="install-heading" className="font-semibold text-ink">
          {t("install.heading")}
        </h2>
        <p className="text-ink-muted text-sm">{t("install.body")}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={prompt.dismiss}>
          {t("install.notNow")}
        </Button>
        <Button onClick={() => void prompt.install()}>{t("install.install")}</Button>
      </div>
    </section>
  );
}

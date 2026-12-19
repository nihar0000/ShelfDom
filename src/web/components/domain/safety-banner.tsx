/** Persistent meetup safety reminder (SPEC.md FR-MSG-08, FR-SAFE-04). */
import { ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

export function SafetyBanner({ className }: { className?: string }) {
  return (
    <aside
      aria-label={t("nav.safety")}
      className={cn(
        "flex items-start gap-2 border border-info bg-surface-2 px-3 py-2 text-sm",
        className,
      )}
    >
      <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-info" />
      <p>
        {t("messages.safety")} <Link to="/safety">{t("listing.safetyGuide")}</Link>
      </p>
    </aside>
  );
}

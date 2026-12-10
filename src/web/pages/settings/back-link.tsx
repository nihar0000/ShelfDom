import { ChevronLeft } from "lucide-react";
import { Link } from "react-router";
import { t } from "../../i18n/t.ts";

export function SettingsBackLink() {
  return (
    <Link to="/settings" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm">
      <ChevronLeft aria-hidden="true" className="size-4" />
      {t("settings.back")}
    </Link>
  );
}

import { useEffect } from "react";
import { t } from "../i18n/t.ts";

/**
 * Unique page titles "{Page} · Shelfdom" (A11Y-05). Pass `exact` for titles that
 * already follow an SEO template (the landing page, §7.4).
 */
export function usePageTitle(title: string, options: { exact?: boolean } = {}): void {
  const full = options.exact ? title : `${title} · ${t("meta.titleSuffix")}`;
  useEffect(() => {
    document.title = full;
  }, [full]);
}

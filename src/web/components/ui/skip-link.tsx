import { t } from "../../i18n/t.ts";

/** The first focusable element on every page; jumps to `#main` (A11Y-04). */
export function SkipLink({ targetId = "main" }: { targetId?: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-(--z-toast) focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:font-medium focus:text-ink focus:shadow-3"
    >
      {t("a11y.skipToContent")}
    </a>
  );
}

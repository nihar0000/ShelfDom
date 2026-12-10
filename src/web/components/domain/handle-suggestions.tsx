import { t } from "../../i18n/t.ts";

/** Available handle suggestions as one-tap buttons (FR-ONB-06, E-1.7). */
export function HandleSuggestions({
  suggestions,
  onPick,
}: {
  suggestions: readonly string[];
  onPick: (handle: string) => void;
}) {
  if (suggestions.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-ink-muted text-sm">{t("onboarding.suggestions")}</span>
      {suggestions.map((handle) => (
        <button
          key={handle}
          type="button"
          onClick={() => onPick(handle)}
          aria-label={t("onboarding.useSuggestion", { handle })}
          className="min-h-11 border border-border-strong px-3 text-sm hover:bg-surface-2"
        >
          @{handle}
        </button>
      ))}
    </div>
  );
}

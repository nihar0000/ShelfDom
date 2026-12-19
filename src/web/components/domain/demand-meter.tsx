/**
 * Demand meter (SPEC.md §5.5, FR-DEM-01 to 05): four steps plus a text label,
 * so the level never depends on colour alone. Counts only, never who (FR-DEM-04).
 */
import { DEMAND_LEVEL, type DemandLevel } from "../../../shared/enums.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

export function DemandMeter({
  level,
  wantedNearby,
  className,
}: {
  level: DemandLevel;
  wantedNearby?: number;
  className?: string;
}) {
  const step = DEMAND_LEVEL.indexOf(level);
  const detail =
    wantedNearby === undefined || wantedNearby === 0
      ? null
      : wantedNearby === 1
        ? t("demand.nearbyWantOne")
        : t("demand.nearbyWant", { count: wantedNearby });
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span aria-hidden="true" className="flex gap-0.5">
        {DEMAND_LEVEL.map((value, index) => (
          <span
            key={value}
            className={cn(
              "h-3 w-2 rounded-xs border border-accent",
              index <= step ? "bg-accent" : "bg-transparent",
            )}
          />
        ))}
      </span>
      <span className="text-sm">
        <span className="font-semibold">{t(`demand.${level}`)}</span>
        {detail ? ` · ${detail}` : null}
      </span>
    </div>
  );
}

/** Distance from the viewer (SPEC.md §2.4, FR-LIST-07): rounded, never more precise than the FSA. */
import { MapPin } from "lucide-react";
import { formatDistance } from "../../../shared/geo/fsa.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

export function DistanceTag({ km, className }: { km: number | null; className?: string }) {
  if (km === null) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-ink-muted text-sm", className)}>
      <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
      {t("distance.away", { distance: formatDistance(km) })}
    </span>
  );
}

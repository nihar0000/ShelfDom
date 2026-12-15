/** Price display (SPEC.md §2.4): CAD, "Free" for 0, "Open to offers" without a price. */
import type { CopyVisibility } from "../../../shared/enums.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { formatPrice } from "../../lib/format.ts";

export interface PriceTagProps {
  visibility: CopyVisibility;
  askingPriceCents: number | null;
  className?: string;
}

export function PriceTag({ visibility, askingPriceCents, className }: PriceTagProps) {
  if (visibility === "private") return null;
  const text =
    visibility === "for_sale" && askingPriceCents !== null
      ? formatPrice(askingPriceCents)
      : t("visibility.open_to_offers");
  return <span className={cn("font-semibold text-ink", className)}>{text}</span>;
}

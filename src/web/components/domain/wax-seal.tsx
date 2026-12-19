/** Decorative wax seal (SPEC.md §5.3, §5.5) with screen-reader text describing the event. */
import { Stamp } from "lucide-react";
import { cn } from "../../lib/cn.ts";

export function WaxSeal({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn("wax-seal size-14", className)} role="img" aria-label={label}>
      <Stamp aria-hidden="true" className="size-6" />
    </span>
  );
}

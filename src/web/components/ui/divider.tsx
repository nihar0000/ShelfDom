import { cn } from "../../lib/cn.ts";

/** Fleuron divider (§5.3). Decorative, so hidden from assistive technology. */
export function Divider({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("fleuron my-8", className)}>
      <svg viewBox="0 0 48 16" className="h-4 w-12" fill="currentColor" aria-hidden="true">
        <path d="M24 1c2.2 3.2 5.4 5 9.5 5.2-4.1.4-7.3 2.4-9.5 7.8-2.2-5.4-5.4-7.4-9.5-7.8C18.6 6 21.8 4.2 24 1Z" />
        <circle cx="6" cy="8" r="1.6" />
        <circle cx="42" cy="8" r="1.6" />
      </svg>
    </div>
  );
}

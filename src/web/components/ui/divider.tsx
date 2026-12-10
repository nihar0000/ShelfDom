import { cn } from "../../lib/cn.ts";

/** Fleuron divider (§5.3). Decorative, so hidden from assistive technology. */
export function Divider({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("fleuron my-8", className)}>
      {/* Hand-sketched quill flourish: single stroke weight, round caps (§5.3). */}
      <svg
        viewBox="0 0 48 16"
        className="h-4 w-12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M24 1.6c1.9 3 4.8 4.9 8.9 5.5-4 .7-6.9 2.6-8.7 7.2-2-4.5-5-6.6-9-7.3 4-.5 7-2.3 8.8-5.4Z" />
        <path d="M4.5 8.6c1.3-1.4 2.9-1.6 4.2-.3M39.4 8.1c1.4 1.2 2.9 1.2 4.1-.2" />
      </svg>
    </div>
  );
}

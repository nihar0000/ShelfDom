import { cn } from "../../lib/cn.ts";

/**
 * The Shelfdom keep (§5.3): three book spines forming castle battlements, an
 * original mark. Decorative: the accessible name comes from the wrapping link.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-8", className)}
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M4 29V7h2.5v2.5h2V7H11v22ZM12.5 29V3H15v2.5h2V3h2.5v26ZM21 29V7h2.5v2.5h2V7H28v22Z"
      />
      <path
        fill="var(--color-gold-deco)"
        d="M4 14h7v1.4H4ZM4 24h7v1.4H4ZM12.5 11h7v1.4h-7ZM12.5 24h7v1.4h-7ZM21 14h7v1.4h-7ZM21 24h7v1.4h-7Z"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-primary", className)}>
      <LogoMark />
      <span className="font-bold font-display text-ink text-xl tracking-[0.12em]">SHELFDOM</span>
    </span>
  );
}

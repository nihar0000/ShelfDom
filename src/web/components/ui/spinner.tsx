import { cn } from "../../lib/cn.ts";

interface SpinnerProps {
  /** Announced to screen readers; omit when visible text already explains the wait. */
  label?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZES = { sm: "size-4", md: "size-6", lg: "size-10" } as const;

export function Spinner({ label, size = "md", className }: SpinnerProps) {
  return (
    <span
      className={cn("inline-flex items-center", className)}
      {...(label ? { role: "status" } : {})}
    >
      <svg
        className={cn("animate-spin motion-reduce:animate-none", SIZES[size])}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

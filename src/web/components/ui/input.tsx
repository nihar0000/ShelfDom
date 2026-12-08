import type { InputHTMLAttributes } from "react";
import { cn } from "../../lib/cn.ts";

export const CONTROL_CLASSES =
  "w-full rounded-md border border-border-strong bg-surface px-3 text-base text-ink transition-colors duration-(--motion-fast) placeholder:text-ink-subtle hover:border-ink-muted disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-70 aria-invalid:border-danger aria-invalid:border-2";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  /** `numeric` shows a "$" prefix and the decimal keypad (§5.5). */
  kind?: "text" | "email" | "search" | "numeric";
  ref?: React.Ref<HTMLInputElement>;
}

/** 16 px text prevents iOS zoom on focus; always used inside a `Field`. */
export function Input({ kind = "text", className, ...props }: InputProps) {
  if (kind === "numeric") {
    return (
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-ink-muted"
        >
          $
        </span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className={cn(CONTROL_CLASSES, "tabular min-h-11 ps-7", className)}
          {...props}
        />
      </div>
    );
  }
  return (
    <input
      type={kind}
      {...(kind === "email" ? { autoComplete: "email", inputMode: "email" as const } : {})}
      className={cn(CONTROL_CLASSES, "min-h-11", className)}
      {...props}
    />
  );
}

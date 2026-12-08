import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> {
  /** Required accessible name: icon-only buttons must be labelled (§5.5). */
  label: string;
  icon: ReactNode;
  variant?: "ghost" | "secondary";
  ref?: React.Ref<HTMLButtonElement>;
}

export function IconButton({
  label,
  icon,
  variant = "ghost",
  className,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-md text-ink transition-colors duration-(--motion-fast) disabled:cursor-not-allowed disabled:opacity-60",
        variant === "ghost"
          ? "hover:bg-surface-2"
          : "border border-border-strong bg-surface hover:bg-surface-2",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="inline-flex">
        {icon}
      </span>
    </button>
  );
}

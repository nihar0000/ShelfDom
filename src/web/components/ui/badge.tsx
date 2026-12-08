import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export type BadgeTone =
  | "neutral"
  | "outline"
  | "primary"
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "info";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-2 text-ink",
  outline: "border border-border-strong text-ink-muted",
  primary: "bg-primary text-on-primary",
  accent: "bg-accent text-on-accent",
  success: "border border-success text-success",
  warning: "border border-warning text-warning",
  danger: "border border-danger text-danger",
  info: "border border-info text-info",
};

export interface BadgeProps {
  tone?: BadgeTone;
  /** Statuses pair colour with an icon and text, never colour alone (A11Y-02). */
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = "neutral", icon, children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 font-medium text-xs leading-4",
        TONES[tone],
        className,
      )}
    >
      {icon ? (
        <span aria-hidden="true" className="inline-flex">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}

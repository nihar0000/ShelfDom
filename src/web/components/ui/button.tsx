import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { Spinner } from "./spinner.tsx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex min-h-11 min-w-11 select-none items-center justify-center gap-2 rounded-md font-medium transition-colors duration-(--motion-fast) ease-standard disabled:cursor-not-allowed disabled:opacity-60 aria-busy:cursor-progress";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary shadow-1 hover:bg-primary-hover active:bg-primary-hover",
  secondary:
    "border border-border-strong bg-surface text-ink hover:bg-surface-2 active:bg-surface-2",
  ghost: "text-ink hover:bg-surface-2 active:bg-surface-2",
  danger: "bg-danger text-surface shadow-1 hover:opacity-90 active:opacity-90",
  link: "min-h-0 min-w-0 px-0 text-link underline underline-offset-2 hover:no-underline",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "px-3 text-sm",
  md: "px-4 text-base",
  lg: "min-h-12 px-6 text-lg",
};

export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(BASE, VARIANTS[variant], variant === "link" ? "" : SIZES[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and `loadingText`, sets `aria-busy` and blocks clicks. */
  loading?: boolean;
  loadingText?: string;
  icon?: ReactNode;
  /** Render the child element (for example a router `Link`) with button styles. */
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

/** Buttons always carry visible text (§5.5); use `IconButton` for icon-only actions. */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingText,
  icon,
  asChild = false,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  const classes = buttonClasses(variant, size, className);
  if (asChild) {
    return <Slot.Root className={classes}>{children}</Slot.Root>;
  }
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner size="sm" /> : icon ? <span aria-hidden="true">{icon}</span> : null}
      <span>{loading ? (loadingText ?? t("common.saving")) : children}</span>
    </button>
  );
}

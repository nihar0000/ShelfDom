import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Primary action: top right on desktop, sticky bottom bar on phones (§5.4). */
  action?: ReactNode;
  className?: string;
}

/** The page's single H1 (A11Y-04); it receives focus on route change (A11Y-05). */
export function PageHeader({ title, subtitle, action, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "mb-6 flex flex-col gap-2 md:flex-row md:items-end md:justify-between",
        className,
      )}
    >
      <div className="flex flex-col gap-1">
        <h1 tabIndex={-1}>{title}</h1>
        {subtitle ? <p className="text-ink-muted">{subtitle}</p> : null}
      </div>
      {action ? (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-(--z-sticky) border-border border-t bg-surface p-3 md:static md:border-0 md:bg-transparent md:p-0">
          {action}
        </div>
      ) : null}
    </header>
  );
}

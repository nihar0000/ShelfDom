import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export interface EmptyStateProps {
  title: string;
  description: string;
  /** Original line art (§5.3); rendered decoratively. */
  illustration?: ReactNode;
  /** One primary action (§5.6). */
  action?: ReactNode;
  headingLevel?: "h1" | "h2" | "h3";
  className?: string;
}

export function EmptyState({
  title,
  description,
  illustration,
  action,
  headingLevel = "h2",
  className,
}: EmptyStateProps) {
  const Heading = headingLevel;
  return (
    <div
      className={cn(
        "mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center",
        className,
      )}
    >
      {illustration ? (
        <div aria-hidden="true" className="text-gold-deco">
          {illustration}
        </div>
      ) : null}
      <Heading
        tabIndex={headingLevel === "h1" ? -1 : undefined}
        className={cn(headingLevel === "h1" ? "" : "font-display text-2xl text-ink")}
      >
        {title}
      </Heading>
      <p className="text-ink-muted">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

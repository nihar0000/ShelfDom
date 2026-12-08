import type { ElementType, HTMLAttributes } from "react";
import { cn } from "../../lib/cn.ts";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** Featured cards add the inner double rule and corner flourishes (§5.2.3, §5.3). */
  featured?: boolean;
  as?: "div" | "article" | "section" | "li";
}

export function Card({ featured = false, as = "div", className, ...props }: CardProps) {
  const Component: ElementType = as;
  return (
    <Component
      className={cn(
        "rounded-lg border border-border bg-surface p-5 text-ink",
        featured ? "card-featured p-7" : "shadow-1",
        className,
      )}
      {...props}
    />
  );
}

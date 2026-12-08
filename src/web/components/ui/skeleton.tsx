import { cn } from "../../lib/cn.ts";

export interface SkeletonProps {
  variant?: "block" | "text" | "cover";
  /** Number of lines for the text variant. */
  lines?: number;
  className?: string;
}

const SHIMMER = "animate-pulse rounded-md bg-surface-2 motion-reduce:animate-none";

/**
 * Loading placeholder shaped like the final layout (§5.6). Hidden from
 * assistive technology; the container sets `aria-busy="true"`.
 */
export function Skeleton({ variant = "block", lines = 3, className }: SkeletonProps) {
  if (variant === "text") {
    return (
      <div aria-hidden="true" className={cn("flex flex-col gap-2", className)}>
        {Array.from({ length: lines }, (_, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder lines never reorder
            key={index}
            className={cn(SHIMMER, "h-4", index === lines - 1 && lines > 1 ? "w-3/5" : "w-full")}
          />
        ))}
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className={cn(SHIMMER, variant === "cover" ? "aspect-2/3 w-full" : "h-24 w-full", className)}
    />
  );
}

/**
 * Infinite scroll trigger (SPEC.md §5.5): loads the next page when it scrolls
 * into view, with a visible **Load more** button as the fallback.
 */
import { useEffect, useRef } from "react";
import { Button } from "./button.tsx";

export interface PaginationSentinelProps {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  loadMoreLabel: string;
  loadingLabel: string;
  endLabel?: string;
}

export function PaginationSentinel({
  hasMore,
  loading,
  onLoadMore,
  loadMoreLabel,
  loadingLabel,
  endLabel,
}: PaginationSentinelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    const node = ref.current;
    if (!node || !hasMore || loading || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMoreRef.current();
      },
      { rootMargin: "400px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading]);

  return (
    <div ref={ref} className="flex justify-center py-4">
      {hasMore ? (
        <Button
          variant="secondary"
          loading={loading}
          loadingText={loadingLabel}
          onClick={onLoadMore}
        >
          {loadMoreLabel}
        </Button>
      ) : endLabel ? (
        <p className="text-ink-muted text-sm">{endLabel}</p>
      ) : null}
    </div>
  );
}

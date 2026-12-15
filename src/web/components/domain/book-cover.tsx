/**
 * Book cover (SPEC.md §5.5, FR-CAT-08): covers load straight from the cover
 * host with S/M/L `srcset`, explicit size and lazy loading; a drawn cover with
 * the title stands in when there is no image or it fails to load.
 */
import { useState } from "react";
import type { Cover } from "../../../shared/schemas/books.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { byline } from "../../lib/format.ts";

const SIZES = {
  sm: { width: 48, height: 72, sizes: "48px" },
  md: { width: 96, height: 144, sizes: "96px" },
  lg: { width: 180, height: 270, sizes: "180px" },
} as const;

export interface BookCoverProps {
  title: string;
  authors: readonly string[];
  cover: Cover | null;
  size?: keyof typeof SIZES;
  /** Load immediately (above the fold). */
  eager?: boolean;
  className?: string;
}

export function BookCover({
  title,
  authors,
  cover,
  size = "md",
  eager = false,
  className,
}: BookCoverProps) {
  const [failed, setFailed] = useState(false);
  const { width, height, sizes } = SIZES[size];
  const author = byline(authors);
  const alt = author
    ? t("book.coverAlt", { title, author })
    : t("book.coverAltNoAuthor", { title });

  if (!cover || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        style={{ width, height }}
        className={cn(
          "flex shrink-0 flex-col justify-between overflow-hidden rounded-sm border border-border-strong bg-surface-2 p-1.5 text-left",
          className,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "line-clamp-4 font-display text-ink",
            size === "sm" ? "text-[0.5rem]" : "text-xs",
          )}
        >
          {title}
        </span>
        {author && size !== "sm" ? (
          <span aria-hidden="true" className="line-clamp-2 text-[0.625rem] text-ink-muted">
            {author}
          </span>
        ) : null}
      </div>
    );
  }
  return (
    <img
      src={cover.medium}
      srcSet={`${cover.small} 45w, ${cover.medium} 180w, ${cover.large} 500w`}
      sizes={sizes}
      width={width}
      height={height}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-sm border border-border object-cover", className)}
      style={{ width, height }}
    />
  );
}

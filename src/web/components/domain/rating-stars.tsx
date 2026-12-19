/**
 * Ratings (SPEC.md §5.5): display as text ("4.6 out of 5 · 12 reviews") with
 * decorative stars; input as a radio group of 1 to 5 stars.
 */
import { Star } from "lucide-react";
import { useId } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

export function RatingStars({
  average,
  count,
  className,
}: {
  average: number | null;
  count?: number;
  className?: string;
}) {
  if (average === null) {
    return <span className={cn("text-ink-muted text-sm", className)}>{t("listing.noRating")}</span>;
  }
  const rounded = Math.round(average);
  const text =
    count === undefined
      ? t("rating.value", { rating: average.toFixed(1) })
      : t("rating.summary", { rating: average.toFixed(1), count });
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm", className)}>
      <span aria-hidden="true" className="flex text-accent">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className={cn("size-3.5", n <= rounded ? "fill-current" : "")} />
        ))}
      </span>
      <span>{text}</span>
    </span>
  );
}

export function RatingInput({
  value,
  onChange,
  error,
}: {
  value: number | null;
  onChange: (rating: number) => void;
  error?: string | null;
}) {
  const name = useId();
  const errorId = `${name}-error`;
  return (
    <fieldset aria-describedby={error ? errorId : undefined} className="flex flex-col gap-1">
      <legend className="font-semibold">{t("rating.label")}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label
            key={n}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center has-focus-visible:outline-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              className="sr-only"
            />
            <Star
              aria-hidden="true"
              className={cn(
                "size-7 text-accent",
                value !== null && n <= value ? "fill-current" : "",
              )}
            />
            <span className="sr-only">
              {n === 1 ? t("rating.starOne") : t("rating.star", { count: n })}
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p id={errorId} className="text-danger text-sm">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Library card (SPEC.md §5.5, FR-LIB-01, FR-DEM-05) in grid or list layout. */
import { MapPin } from "lucide-react";
import { Link } from "react-router";
import { showsDemandBadge } from "../../../shared/demand.ts";
import type { Copy } from "../../../shared/schemas/library.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { byline, visibilityLabel } from "../../lib/format.ts";
import { Badge } from "../ui/badge.tsx";
import { BookCover } from "./book-cover.tsx";
import { PriceTag } from "./price-tag.tsx";

export function CopyCard({ copy, layout }: { copy: Copy; layout: "grid" | "list" }) {
  const { work } = copy;
  const chips = (
    <div className="flex flex-wrap gap-1.5">
      {copy.visibility !== "private" ? (
        <Badge tone="primary">{visibilityLabel(copy.visibility)}</Badge>
      ) : null}
      {showsDemandBadge(copy.demandLevel) && copy.demandLevel ? (
        <Badge tone="success">{t(`demand.${copy.demandLevel}`)}</Badge>
      ) : null}
      {copy.availability !== "available" ? (
        <Badge tone="warning">{t(`availability.${copy.availability}`)}</Badge>
      ) : null}
    </div>
  );
  return (
    <li className={cn(layout === "grid" ? "flex" : "border-border border-b last:border-b-0")}>
      <Link
        to={`/library/${copy.id}`}
        className={cn(
          "flex w-full gap-3 rounded-sm p-2 text-ink no-underline hover:bg-surface-2",
          layout === "grid" ? "flex-col" : "items-start",
        )}
      >
        <BookCover
          title={work.title}
          authors={work.authors}
          cover={work.cover}
          size={layout === "grid" ? "md" : "sm"}
          className={layout === "grid" ? "mx-auto" : ""}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="line-clamp-2 font-semibold">{work.title}</span>
          {work.authors.length > 0 ? (
            <span className="line-clamp-1 text-ink-muted text-sm">{byline(work.authors)}</span>
          ) : null}
          {copy.locationHint && layout === "list" ? (
            <span className="flex items-center gap-1 text-ink-muted text-xs">
              <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
              {copy.locationHint}
            </span>
          ) : null}
          <PriceTag
            visibility={copy.visibility}
            askingPriceCents={copy.askingPriceCents}
            className="text-sm"
          />
          {chips}
        </div>
      </Link>
    </li>
  );
}

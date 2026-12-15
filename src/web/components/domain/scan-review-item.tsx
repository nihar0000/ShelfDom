/**
 * One detected book in scan review (SPEC.md FR-SCAN-10, E-2.3 to E-2.5, §5.5):
 * a checkbox labelled with the matched title, the state note, and
 * **Search manually** for unmatched or doubtful items.
 */
import { Search } from "lucide-react";
import type { Work } from "../../../shared/schemas/books.ts";
import type { ScanItem } from "../../../shared/schemas/scans.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { byline } from "../../lib/format.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { BookCover } from "./book-cover.tsx";

export interface ScanReviewItemProps {
  item: ScanItem;
  /** A book the member picked with **Search manually**, overriding the match. */
  chosen: Work | null;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onSearch: () => void;
  disabled?: boolean;
}

export function ScanReviewItem({
  item,
  chosen,
  checked,
  onCheckedChange,
  onSearch,
  disabled = false,
}: ScanReviewItemProps) {
  const work = chosen ?? item.match?.work ?? null;
  const pending = item.status === "pending";
  const rawText = item.rawAuthor ? `${item.rawTitle}, ${item.rawAuthor}` : item.rawTitle;

  let note: { text: string; tone: "warning" | "info" | "danger" | "success" } | null = null;
  if (chosen) note = { text: t("scanReview.chosen"), tone: "success" };
  else if (item.isDuplicate) note = { text: t("scanReview.duplicate"), tone: "info" };
  else if (item.status === "needs_review")
    note = { text: t("scanReview.checkThis"), tone: "warning" };
  else if (item.status === "unmatched") note = { text: t("scanReview.unmatched"), tone: "danger" };

  return (
    <li
      className={cn(
        "flex items-start gap-3 border-border border-b py-3 last:border-b-0",
        pending && "animate-pulse",
      )}
      aria-busy={pending || undefined}
    >
      {work ? (
        <BookCover title={work.title} authors={work.authors} cover={work.cover} size="sm" />
      ) : (
        <div aria-hidden="true" className="h-[72px] w-12 shrink-0 rounded-sm bg-surface-2" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {work ? (
          <Checkbox
            label={work.authors.length > 0 ? `${work.title} · ${byline(work.authors)}` : work.title}
            description={`${t("scanReview.readAs", { text: rawText })} · ${item.locationHint}`}
            checked={checked}
            onCheckedChange={onCheckedChange}
            disabled={disabled}
          />
        ) : (
          <>
            <p className="font-semibold text-ink">{pending ? t("scanReview.matching") : rawText}</p>
            <p className="text-ink-muted text-sm">{item.locationHint}</p>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {note ? <Badge tone={note.tone}>{note.text}</Badge> : null}
          {!pending && (item.status !== "matched" || chosen) ? (
            <Button
              variant="ghost"
              size="sm"
              icon={<Search className="size-4" />}
              onClick={onSearch}
              disabled={disabled}
            >
              {t("scanReview.searchManually")}
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

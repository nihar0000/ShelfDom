/** Search result card (SPEC.md §5.5, FR-OWN-02): cover, title, author, year, "On your shelf". */
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Work } from "../../../shared/schemas/books.ts";
import { t } from "../../i18n/t.ts";
import { byline } from "../../lib/format.ts";
import { Badge } from "../ui/badge.tsx";
import { Card } from "../ui/card.tsx";
import { BookCover } from "./book-cover.tsx";

export interface BookCardProps {
  work: Work;
  ownedByMe?: boolean | null;
  action?: ReactNode;
}

export function BookCard({ work, ownedByMe, action }: BookCardProps) {
  return (
    <Card as="li" className="flex items-start gap-3 p-3">
      <BookCover title={work.title} authors={work.authors} cover={work.cover} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link to={`/b/${work.id}/${work.slug}`} className="font-semibold text-ink">
          {work.title}
        </Link>
        {work.authors.length > 0 ? (
          <span className="text-ink-muted text-sm">{byline(work.authors)}</span>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {work.firstPublishYear ? (
            <span className="text-ink-muted text-xs">
              {t("book.firstPublished", { year: work.firstPublishYear })}
            </span>
          ) : null}
          {ownedByMe ? <Badge tone="success">{t("book.onYourShelf")}</Badge> : null}
        </div>
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </Card>
  );
}

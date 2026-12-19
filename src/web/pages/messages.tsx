/** `/messages` (SPEC.md §2.1, FR-MSG-04, FR-MSG-05): the inbox, refreshed every 60 s while visible. */
import { Link } from "react-router";
import { formatDisplayDate } from "../../shared/dates.ts";
import { BookCover } from "../components/domain/book-cover.tsx";
import { partyName } from "../components/domain/offer-card.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { useConversations } from "../hooks/use-messages.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { cn } from "../lib/cn.ts";

export function MessagesPage() {
  usePageTitle(t("messages.title"));
  const conversations = useConversations();
  const items = conversations.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("messages.title")} />
      {conversations.isPending ? (
        <ListSkeleton />
      ) : conversations.isError ? (
        <QueryError error={conversations.error} onRetry={() => void conversations.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t("messages.emptyHeading")}
          description={t("messages.emptyBody")}
          action={
            <Link to="/explore" className={buttonClasses("primary", "md", "no-underline")}>
              {t("messages.browse")}
            </Link>
          }
        />
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-border border border-border bg-surface">
            {items.map((conversation) => {
              const unread = conversation.unreadCount > 0;
              return (
                <li key={conversation.id}>
                  <Link
                    to={`/messages/${conversation.id}`}
                    className={cn(
                      "flex items-center gap-3 p-3 text-ink no-underline hover:bg-surface-2",
                      unread && "bg-surface-2",
                    )}
                  >
                    <BookCover
                      title={conversation.copy.work.title}
                      authors={conversation.copy.work.authors}
                      cover={conversation.copy.work.cover}
                      size="sm"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={cn("line-clamp-1", unread && "font-semibold")}>
                        {partyName(conversation.counterpart)}
                      </span>
                      <span className="line-clamp-1 text-ink-muted text-sm">
                        {conversation.copy.work.title}
                      </span>
                      {conversation.lastMessagePreview ? (
                        <span className="line-clamp-1 text-sm">
                          {conversation.lastMessagePreview}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="text-ink-muted text-xs">
                        {formatDisplayDate(Date.parse(conversation.lastMessageAt), Date.now())}
                      </span>
                      {unread ? (
                        <Badge tone="info">
                          {t("messages.unread", { count: conversation.unreadCount })}
                        </Badge>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <PaginationSentinel
            hasMore={conversations.hasNextPage}
            loading={conversations.isFetchingNextPage}
            onLoadMore={() => void conversations.fetchNextPage()}
            loadMoreLabel={t("explore.loadMore")}
            loadingLabel={t("wanted.loadingMore")}
          />
        </>
      )}
    </>
  );
}

/** `/notifications` (SPEC.md §2.1, FR-NOTIF-01): newest first; opening one marks it read. */

import { NotificationItem } from "../components/domain/notification-item.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Button } from "../components/ui/button.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { PaginationSentinel } from "../components/ui/pagination-sentinel.tsx";
import { useMarkNotificationsRead, useNotifications } from "../hooks/use-notifications.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

export function NotificationsPage() {
  usePageTitle(t("notifications.title"));
  const notifications = useNotifications();
  const markRead = useMarkNotificationsRead();
  const items = notifications.data?.pages.flatMap((page) => page.items) ?? [];
  const anyUnread = items.some((item) => item.readAt === null);
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader
        title={t("notifications.title")}
        action={
          anyUnread ? (
            <Button
              variant="secondary"
              loading={markRead.isPending}
              onClick={() => markRead.mutate({ all: true })}
            >
              {t("notifications.markAll")}
            </Button>
          ) : undefined
        }
      />
      {notifications.isPending ? (
        <ListSkeleton />
      ) : notifications.isError ? (
        <QueryError error={notifications.error} onRetry={() => void notifications.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t("notifications.emptyHeading")}
          description={t("notifications.emptyBody")}
        />
      ) : (
        <>
          <ul className="border border-border bg-surface">
            {items.map((notification) => {
              const read = () => {
                if (notification.readAt === null) markRead.mutate({ ids: [notification.id] });
              };
              return (
                <NotificationItem
                  key={notification.id}
                  notification={notification}
                  onOpen={read}
                  onMarkRead={read}
                />
              );
            })}
          </ul>
          <PaginationSentinel
            hasMore={notifications.hasNextPage}
            loading={notifications.isFetchingNextPage}
            onLoadMore={() => void notifications.fetchNextPage()}
            loadMoreLabel={t("notifications.loadMore")}
            loadingLabel={t("notifications.loadingMore")}
          />
        </>
      )}
    </>
  );
}

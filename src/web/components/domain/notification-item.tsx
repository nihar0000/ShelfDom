/** One notification (SPEC.md §5.5, FR-NOTIF-01): links to its `href`; unread ones can be marked read. */
import { Link } from "react-router";
import { formatDisplayDate } from "../../../shared/dates.ts";
import type { Notification } from "../../../shared/schemas/notifications.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { Button } from "../ui/button.tsx";

export function NotificationItem({
  notification,
  onOpen,
  onMarkRead,
}: {
  notification: Notification;
  onOpen: () => void;
  onMarkRead: () => void;
}) {
  const unread = notification.readAt === null;
  return (
    <li
      className={cn(
        "flex items-start gap-3 border-border border-b p-3 last:border-b-0",
        unread && "bg-surface-2",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("mt-2 size-2 shrink-0 rounded-full", unread ? "bg-primary" : "")}
      />
      <Link
        to={notification.href}
        onClick={onOpen}
        className="min-w-0 flex-1 text-ink no-underline"
      >
        <span className="block font-semibold">
          {unread ? <span className="sr-only">{`${t("notifications.unread")}: `}</span> : null}
          {notification.title}
        </span>
        <span className="block">{notification.body}</span>
        <span className="block text-ink-muted text-xs">
          {formatDisplayDate(Date.parse(notification.createdAt), Date.now())}
        </span>
      </Link>
      {unread ? (
        <Button variant="ghost" size="sm" onClick={onMarkRead}>
          {t("notifications.markRead")}
        </Button>
      ) : null}
    </li>
  );
}

/** Header bell (SPEC.md §5.5, FR-NOTIF-01): "Notifications, 3 unread". */
import { Bell } from "lucide-react";
import { Link } from "react-router";
import { t } from "../../i18n/t.ts";

export function NotificationBell({ unread }: { unread: number }) {
  const label =
    unread > 0 ? t("a11y.notificationsUnread", { count: unread }) : t("a11y.notifications");
  return (
    <Link
      to="/notifications"
      aria-label={label}
      className="relative inline-flex min-h-11 min-w-11 items-center justify-center text-ink"
    >
      <Bell aria-hidden="true" className="size-6" />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 min-w-5 rounded-sm bg-primary px-1 text-center font-semibold text-[0.6875rem] text-on-primary leading-5"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}

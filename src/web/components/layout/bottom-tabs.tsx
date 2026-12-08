import { BookOpen, Camera, Compass, Home, MessageSquare } from "lucide-react";
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

interface Tab {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

/**
 * Mobile bottom tabs (§5.2.4): Home, Library, Scan (raised wax seal), Explore,
 * Messages with an unread badge. Hidden from `lg` up, where the rail takes over.
 */
export function BottomTabs({ unreadMessages = 0 }: { unreadMessages?: number }) {
  const tabs: Tab[] = [
    { to: "/home", label: t("nav.home"), icon: <Home className="size-6" /> },
    { to: "/library", label: t("nav.library"), icon: <BookOpen className="size-6" /> },
    { to: "/explore", label: t("nav.explore"), icon: <Compass className="size-6" /> },
    {
      to: "/messages",
      label: t("nav.messages"),
      icon: <MessageSquare className="size-6" />,
      badge: unreadMessages,
    },
  ];
  const [first, second, ...rest] = tabs;

  const renderTab = (tab: Tab) => (
    <li key={tab.to} className="flex flex-1 justify-center">
      <NavLink
        to={tab.to}
        className={({ isActive }) =>
          cn(
            "relative flex min-h-14 min-w-14 flex-col items-center justify-center gap-0.5 px-2 text-xs no-underline",
            isActive ? "font-semibold text-primary" : "text-ink-muted",
          )
        }
      >
        <span aria-hidden="true">{tab.icon}</span>
        <span>{tab.label}</span>
        {tab.badge ? (
          <span className="absolute top-1 right-1 min-w-5 rounded-full bg-primary px-1 text-center font-semibold text-[0.6875rem] text-on-primary leading-5">
            {tab.badge > 99 ? "99+" : tab.badge}
            <span className="sr-only">{` ${t("a11y.unreadBadge", { count: tab.badge })}`}</span>
          </span>
        ) : null}
      </NavLink>
    </li>
  );

  return (
    <nav
      aria-label={t("a11y.mainNavigation")}
      className="fixed inset-x-0 bottom-0 z-(--z-tabs) border-border border-t bg-surface pb-[env(safe-area-inset-bottom)] shadow-2 lg:hidden"
    >
      <ul className="mx-auto flex max-w-xl items-end">
        {first ? renderTab(first) : null}
        {second ? renderTab(second) : null}
        <li className="flex flex-1 justify-center">
          <NavLink
            to="/scan"
            className="-mt-6 flex flex-col items-center gap-0.5 text-ink text-xs no-underline"
          >
            <span className="wax-seal size-16">
              <Camera aria-hidden="true" className="size-7" />
            </span>
            <span className="font-semibold">{t("nav.scan")}</span>
          </NavLink>
        </li>
        {rest.map(renderTab)}
      </ul>
    </nav>
  );
}

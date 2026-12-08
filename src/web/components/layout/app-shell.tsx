import { BookOpen, Camera, Compass, Home, MessageSquare } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { SkipLink } from "../ui/skip-link.tsx";
import { BottomTabs } from "./bottom-tabs.tsx";
import { LogoMark, Wordmark } from "./logo.tsx";

export interface AppShellProps {
  children: ReactNode;
  /** Header slots filled by features: global search (M3), bell (M4), avatar menu (M2). */
  search?: ReactNode;
  headerActions?: ReactNode;
  /** Optional right panel on large screens (demand, trade checklist). */
  aside?: ReactNode;
  unreadMessages?: number;
}

const RAIL_ITEMS = [
  { to: "/home", key: "nav.home", icon: Home },
  { to: "/library", key: "nav.library", icon: BookOpen },
  { to: "/scan", key: "nav.scan", icon: Camera },
  { to: "/explore", key: "nav.explore", icon: Compass },
  { to: "/messages", key: "nav.messages", icon: MessageSquare },
] as const;

/**
 * Member shell (§5.4, §5.2.4): header, main content, bottom tabs on phones and a
 * left navigation rail from `lg` up, with a skip link first.
 */
export function AppShell({
  children,
  search,
  headerActions,
  aside,
  unreadMessages = 0,
}: AppShellProps) {
  return (
    <div className="min-h-dvh">
      <SkipLink />
      <header className="sticky top-0 z-(--z-sticky) border-border border-b bg-surface">
        <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-4 py-2 md:px-6">
          <Link
            to="/home"
            aria-label={t("brand.homeLink")}
            className="inline-flex min-h-11 items-center no-underline"
          >
            <LogoMark className="text-primary md:hidden" />
            <Wordmark className="hidden md:inline-flex" />
          </Link>
          <div className="min-w-0 flex-1">{search}</div>
          <div className="flex items-center gap-1">{headerActions}</div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1200px] gap-6 px-4 md:px-6">
        <nav
          aria-label={t("a11y.mainNavigation")}
          className="sticky top-16 hidden h-fit w-52 shrink-0 py-6 lg:block"
        >
          <ul className="flex flex-col gap-1">
            {RAIL_ITEMS.map(({ to, key, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-11 items-center gap-3 rounded-md px-3 font-medium no-underline hover:bg-surface-2",
                      isActive ? "bg-surface-2 text-primary" : "text-ink",
                    )
                  }
                >
                  <Icon aria-hidden="true" className="size-5" />
                  <span>{t(key)}</span>
                  {to === "/messages" && unreadMessages > 0 ? (
                    <span className="ms-auto rounded-full bg-primary px-2 font-semibold text-on-primary text-xs leading-5">
                      {unreadMessages}
                      <span className="sr-only">{` ${t("a11y.unreadBadge", { count: unreadMessages })}`}</span>
                    </span>
                  ) : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 py-6 pb-28 outline-none lg:pb-10">
          {children}
        </main>

        {aside ? <aside className="hidden w-72 shrink-0 py-6 lg:block">{aside}</aside> : null}
      </div>

      <BottomTabs unreadMessages={unreadMessages} />
    </div>
  );
}

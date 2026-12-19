import {
  Bookmark,
  BookUp,
  Gavel,
  Handshake,
  LogOut,
  ScrollText,
  Settings,
  Shield,
} from "lucide-react";
import { Link } from "react-router";
import type { Me } from "../../../shared/schemas/me.ts";
import { useSignOut } from "../../hooks/use-session.ts";
import { t } from "../../i18n/t.ts";
import { Avatar } from "../ui/avatar.tsx";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "../ui/dropdown-menu.tsx";

const MARKET_LINKS = [
  { to: "/offers", key: "nav.offers", icon: Handshake },
  { to: "/wanted", key: "nav.wanted", icon: ScrollText },
  { to: "/loans", key: "nav.loans", icon: BookUp },
  { to: "/crest", key: "nav.crest", icon: Shield },
  { to: "/saved", key: "nav.saved", icon: Bookmark },
] as const;

/** The header avatar menu (§5.4): marketplace pages, settings and sign out. */
export function UserMenu({ user }: { user: Me }) {
  const signOut = useSignOut("device");
  return (
    <DropdownMenu
      trigger={
        <button
          type="button"
          aria-label={t("avatar.menu")}
          className="inline-flex min-h-11 min-w-11 items-center justify-center"
        >
          <Avatar avatar={user.avatar} displayName={user.displayName} size="sm" />
        </button>
      }
    >
      {user.handle ? (
        <DropdownMenuLabel>{t("avatar.signedInAs", { handle: user.handle })}</DropdownMenuLabel>
      ) : null}
      {user.status === "active"
        ? MARKET_LINKS.map(({ to, key, icon: Icon }) => (
            <DropdownMenuItem key={to} asChild>
              <Link to={to}>
                <Icon aria-hidden="true" className="size-4" />
                {t(key)}
              </Link>
            </DropdownMenuItem>
          ))
        : null}
      {user.role === "admin" && user.status === "active" ? (
        <DropdownMenuItem asChild>
          <Link to="/admin">
            <Gavel aria-hidden="true" className="size-4" />
            {t("nav.admin")}
          </Link>
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem asChild>
        <Link to="/settings">
          <Settings aria-hidden="true" className="size-4" />
          {t("nav.settings")}
        </Link>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => signOut.mutate()} disabled={signOut.isPending}>
        <LogOut aria-hidden="true" className="size-4" />
        {t("avatar.signOut")}
      </DropdownMenuItem>
    </DropdownMenu>
  );
}

/** `/settings` (SPEC.md §2.1): sections available to this account's status. */
import { Bell, ChevronRight, FileDown, Lock, MapPin, ShieldCheck, UserRound } from "lucide-react";
import { Link, useOutletContext } from "react-router";
import type { Me } from "../../../shared/schemas/me.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { type MessageKey, t } from "../../i18n/t.ts";

const SECTIONS = [
  {
    to: "/settings/profile",
    title: "settings.profile",
    hint: "settings.profileHint",
    icon: UserRound,
    memberOnly: true,
  },
  {
    to: "/settings/location",
    title: "settings.location",
    hint: "settings.locationHint",
    icon: MapPin,
    memberOnly: true,
  },
  {
    to: "/settings/notifications",
    title: "settings.notifications",
    hint: "settings.notificationsHint",
    icon: Bell,
    memberOnly: true,
  },
  {
    to: "/settings/privacy",
    title: "settings.privacy",
    hint: "settings.privacyHint",
    icon: Lock,
    memberOnly: true,
  },
  {
    to: "/settings/data",
    title: "settings.data",
    hint: "settings.dataHint",
    icon: FileDown,
    memberOnly: false,
  },
  {
    to: "/settings/security",
    title: "settings.security",
    hint: "settings.securityHint",
    icon: ShieldCheck,
    memberOnly: false,
  },
] as const satisfies readonly {
  to: string;
  title: MessageKey;
  hint: MessageKey;
  memberOnly: boolean;
  icon: unknown;
}[];

export function SettingsIndexPage() {
  usePageTitle(t("settings.title"));
  const user = useOutletContext<Me>();
  const sections = SECTIONS.filter((section) => user.status === "active" || !section.memberOnly);
  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("settings.heading")} />
      <ul className="flex flex-col divide-y divide-border border border-border bg-surface">
        {sections.map(({ to, title, hint, icon: Icon }) => (
          <li key={to}>
            <Link
              to={to}
              className="flex min-h-16 items-center gap-4 px-4 py-3 text-ink no-underline hover:bg-surface-2"
            >
              <Icon aria-hidden="true" className="size-5 text-primary" />
              <span className="flex flex-1 flex-col">
                <span className="font-medium">{t(title)}</span>
                <span className="text-ink-muted text-sm">{t(hint)}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 text-ink-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Client-side redirect rules (SPEC.md §2.1). The server enforces access on every
 * API call (§2.2); these only route people to the right page.
 */
import type { ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import type { Me } from "../../../shared/schemas/me.ts";
import { useSession } from "../../hooks/use-session.ts";
import { t } from "../../i18n/t.ts";
import { buttonClasses } from "../ui/button.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { ErrorState } from "../ui/error-state.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { AppShell } from "./app-shell.tsx";
import { GlobalSearch } from "./global-search.tsx";
import { PublicShell } from "./public-shell.tsx";
import { UserMenu } from "./user-menu.tsx";

function FullPageStatus({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center px-4">{children}</div>;
}

/** Waits for the session, then renders `children(user)`; visitors go to `/login?next=` (rule 1). */
function WithSession({ children }: { children: (user: Me) => ReactNode }) {
  const location = useLocation();
  const session = useSession();
  if (session.isPending) {
    return (
      <FullPageStatus>
        <Spinner label={t("guard.loading")} />
      </FullPageStatus>
    );
  }
  if (session.isError) {
    return (
      <FullPageStatus>
        <ErrorState
          headingLevel="h1"
          title={t("errorBoundary.heading")}
          description={t("errorBoundary.body")}
          onRetry={() => void session.refetch()}
        />
      </FullPageStatus>
    );
  }
  if (!session.data) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <>{children(session.data)}</>;
}

function SuspendedNotice() {
  return (
    <EmptyState
      headingLevel="h1"
      title={t("guard.suspendedHeading")}
      description={t("guard.suspendedBody")}
      action={
        <Link to="/settings/security" className={buttonClasses("primary", "md", "no-underline")}>
          {t("guard.securityLink")}
        </Link>
      }
    />
  );
}

/**
 * Member pages in the AppShell. Pending users go to onboarding (rule 2);
 * suspended members see a notice unless `allowSuspended` (rule 3).
 */
export function MemberLayout({ allow = "member" }: { allow?: "member" | "suspended" | "pending" }) {
  return (
    <WithSession>
      {(user) => {
        if (user.status === "pending_onboarding" && allow !== "pending") {
          return <Navigate to="/onboarding" replace />;
        }
        const blocked = user.status === "suspended" && allow === "member";
        return (
          <AppShell search={<GlobalSearch />} headerActions={<UserMenu user={user} />}>
            {blocked ? <SuspendedNotice /> : <Outlet context={user} />}
          </AppShell>
        );
      }}
    </WithSession>
  );
}

/** Onboarding pages: pending users only; everyone else moves on. */
export function PendingOnly() {
  return (
    <WithSession>
      {(user) =>
        user.status === "pending_onboarding" ? (
          <Outlet context={user} />
        ) : (
          <Navigate to="/home" replace />
        )
      }
    </WithSession>
  );
}

/**
 * Pages open to everyone (the book page, §2.1): active members see them in the
 * AppShell, everyone else in the PublicShell.
 */
export function EveryoneLayout() {
  const session = useSession();
  const user = session.data;
  // Wait for the session so members don't see the public shell flash first.
  if (session.isPending) {
    return (
      <FullPageStatus>
        <Spinner label={t("guard.loading")} />
      </FullPageStatus>
    );
  }
  if (user && user.status === "active") {
    return (
      <AppShell search={<GlobalSearch />} headerActions={<UserMenu user={user} />}>
        <Outlet context={user} />
      </AppShell>
    );
  }
  return <PublicShell />;
}

// Route-level components, so the router can load the guards as lazy chunks.
export const MemberRoute = () => <MemberLayout allow="member" />;
export const SessionRoute = () => <MemberLayout allow="pending" />;
export const PendingRoute = PendingOnly;

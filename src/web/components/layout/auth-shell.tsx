import type { ReactNode } from "react";
import { Link } from "react-router";
import { t } from "../../i18n/t.ts";
import { SkipLink } from "../ui/skip-link.tsx";
import { Wordmark } from "./logo.tsx";

/** Centred card on parchment with no navigation: login, verify, onboarding (§5.4). */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <SkipLink />
      <header>
        <Link
          to="/"
          aria-label={t("brand.homeLink")}
          className="inline-flex min-h-11 items-center no-underline"
        >
          <Wordmark />
        </Link>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="card-featured w-full max-w-md bg-surface p-6 outline-none sm:p-8"
      >
        {children}
      </main>
    </div>
  );
}

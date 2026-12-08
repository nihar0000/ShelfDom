import { Link, Outlet } from "react-router";
import { t } from "../../i18n/t.ts";
import { buttonClasses } from "../ui/button.tsx";
import { SkipLink } from "../ui/skip-link.tsx";
import { Wordmark } from "./logo.tsx";
import { ThemeSwitcher } from "./theme-switcher.tsx";
import { TopNav } from "./top-nav.tsx";

const FOOTER_LINKS = [
  { to: "/about", key: "nav.about" },
  { to: "/safety", key: "nav.safety" },
  { to: "/guidelines", key: "nav.guidelines" },
  { to: "/terms", key: "nav.terms" },
  { to: "/privacy", key: "nav.privacy" },
  { to: "/contact", key: "nav.contact" },
] as const;

/** Visitor shell (§5.4): header with Explore, How it works, Sign in / Join, and footer. */
export function PublicShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="border-border border-b bg-surface/80">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-2 md:px-6">
          <Link
            to="/"
            aria-label={t("brand.homeLink")}
            className="inline-flex min-h-11 items-center no-underline"
          >
            <Wordmark />
          </Link>
          <TopNav
            label={t("a11y.mainNavigation")}
            className="hidden md:block"
            items={[
              { to: "/explore", label: t("nav.explore") },
              { to: "/how-it-works", label: t("nav.howItWorks") },
            ]}
          />
          <div className="flex items-center gap-2">
            <Link to="/login" className={buttonClasses("ghost", "sm", "no-underline")}>
              {t("nav.signIn")}
            </Link>
            <Link to="/login" className={buttonClasses("primary", "sm", "no-underline")}>
              {t("nav.join")}
            </Link>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>

      <footer className="border-border border-t bg-surface-2">
        <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-10 md:grid-cols-[1fr_auto] md:px-6">
          <div className="flex flex-col gap-4">
            <Wordmark />
            <nav aria-label={t("a11y.footerNavigation")}>
              <ul className="flex flex-wrap gap-x-1 gap-y-1">
                {FOOTER_LINKS.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className="inline-flex min-h-11 items-center px-2 text-ink">
                      {t(link.key)}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <p className="text-ink-muted text-sm">{t("footer.attributions")}</p>
            <p className="text-ink-muted text-sm">
              {t("footer.madeIn")} {t("footer.copyright", { year: new Date().getUTCFullYear() })}
            </p>
          </div>
          <ThemeSwitcher />
        </div>
      </footer>
    </div>
  );
}

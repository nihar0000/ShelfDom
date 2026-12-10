import { useQueryClient } from "@tanstack/react-query";
import {
  BookMarked,
  Camera,
  Handshake,
  Library,
  ScrollText,
  Search,
  Shield,
  Tags,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Divider } from "../components/ui/divider.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

/** Hand-drawn hint arrow curling up towards the shelf (§5.3). Decorative. */
function HintArrow() {
  return (
    <svg
      viewBox="0 0 48 40"
      className="h-8 w-10 shrink-0 text-gold-deco"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M44 34c-9 1.6-19-.4-25.6-6.3C12.6 22.6 9.8 15 9.4 6.4" />
      <path d="M4.2 11.6c1.9-2.6 3.6-4.9 5.1-7.4 1.8 2.2 3.8 4.2 6.2 6.1" />
    </svg>
  );
}

/** Original line art: an arched bookcase in the keep (§5.3). Decorative. */
function ShelfIllustration() {
  return (
    <svg
      viewBox="0 0 240 200"
      className="h-auto w-full max-w-sm text-ink-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M30 190V70a90 60 0 0 1 180 0v120" />
      <path d="M44 190V74a76 48 0 0 1 152 0v116" stroke="var(--color-gold-deco)" />
      <path d="M44 112h152M44 152h152M30 190h180" />
      <g fill="var(--color-primary)" stroke="none">
        <rect x="54" y="80" width="10" height="32" rx="1.5" />
        <rect x="90" y="122" width="11" height="30" rx="1.5" />
        <rect x="150" y="160" width="10" height="30" rx="1.5" />
      </g>
      <g fill="var(--color-accent)" stroke="none">
        <rect x="66" y="86" width="9" height="26" rx="1.5" />
        <rect x="128" y="124" width="10" height="28" rx="1.5" />
        <rect x="64" y="162" width="11" height="28" rx="1.5" />
      </g>
      <g fill="var(--color-gold-deco)" stroke="none">
        <rect x="77" y="82" width="8" height="30" rx="1.5" />
        <rect x="103" y="126" width="9" height="26" rx="1.5" />
        <rect x="162" y="164" width="9" height="26" rx="1.5" />
      </g>
      <path d="M140 112l10-30 8 3-10 30z" />
      <path d="M77 162h9v28h-9zM114 120h10v32h-10zM172 82h9v30h-9z" />
      <circle cx="120" cy="44" r="7" stroke="var(--color-gold-deco)" />
      <path d="M120 30v-6M106 44h-6M140 44h-6" stroke="var(--color-gold-deco)" />
    </svg>
  );
}

function Step({
  number,
  icon,
  title,
  body,
}: {
  number: number;
  icon: ReactNode;
  title: string;
  body: string;
}) {
  return (
    <li className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="wax-seal size-12 font-bold font-display text-2xl" aria-hidden="true">
          {number}
        </span>
        <span aria-hidden="true" className="text-accent">
          {icon}
        </span>
      </div>
      <h3 className="text-xl">{title}</h3>
      <p className="text-ink-muted">{body}</p>
    </li>
  );
}

function Feature({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <Card as="li" className="flex flex-col gap-2">
      <span aria-hidden="true" className="text-primary">
        {icon}
      </span>
      <h3 className="text-xl">{title}</h3>
      <p className="text-ink-muted">{body}</p>
    </Card>
  );
}

/** `/` (§2.1): pre-rendered at build time and hydrated (§7.1). */
/**
 * §2.1: signed-in members go straight to their dashboard. Checked after first
 * paint through a dynamic import, so the session client stays out of the
 * landing page's initial JavaScript.
 */
function useMemberRedirect(): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    import("../hooks/use-session.ts")
      .then(({ sessionQuery }) => queryClient.fetchQuery(sessionQuery))
      .then((user) => {
        if (active && user?.status === "active") navigate("/home", { replace: true });
      })
      .catch(() => {
        // A visitor, or the API is unreachable: stay on the landing page.
      });
    return () => {
      active = false;
    };
  }, [queryClient, navigate]);
}

export function LandingPage() {
  usePageTitle(t("meta.landingTitle"), { exact: true });
  useMemberRedirect();
  return (
    <>
      <section className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 pt-12 pb-16 md:grid-cols-[1.2fr_1fr] md:px-6 md:pt-20">
        <div className="flex flex-col gap-6">
          <p className="font-semibold text-accent text-sm uppercase tracking-[0.14em]">
            {t("landing.eyebrow")}
          </p>
          <h1 tabIndex={-1}>{t("landing.heroTitle")}</h1>
          <p className="max-w-(--reading-width) text-ink-muted text-lg">{t("landing.heroBody")}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link to="/login" className={buttonClasses("primary", "lg", "no-underline")}>
              <Camera aria-hidden="true" className="size-5" />
              {t("landing.primaryCta")}
            </Link>
            <Link to="/explore" className={buttonClasses("secondary", "lg", "no-underline")}>
              <Search aria-hidden="true" className="size-5" />
              {t("landing.secondaryCta")}
            </Link>
          </div>
        </div>
        <figure className="flex flex-col items-center gap-2">
          <ShelfIllustration />
          <figcaption className="marginalia flex items-end gap-2">
            <HintArrow />
            {t("landing.heroHint")}
          </figcaption>
        </figure>
      </section>

      <section aria-labelledby="steps-title" className="bg-surface py-16">
        <div className="mx-auto max-w-[1200px] px-4 md:px-6">
          <h2 id="steps-title" className="text-center">
            {t("landing.stepsTitle")}
          </h2>
          <Divider />
          <ol className="grid gap-10 md:grid-cols-3">
            <Step
              number={1}
              icon={<Camera className="size-6" />}
              title={t("landing.steps.scanTitle")}
              body={t("landing.steps.scanBody")}
            />
            <Step
              number={2}
              icon={<Tags className="size-6" />}
              title={t("landing.steps.listTitle")}
              body={t("landing.steps.listBody")}
            />
            <Step
              number={3}
              icon={<Handshake className="size-6" />}
              title={t("landing.steps.tradeTitle")}
              body={t("landing.steps.tradeBody")}
            />
          </ol>
        </div>
      </section>

      <section aria-labelledby="features-title" className="py-16">
        <div className="mx-auto max-w-[1200px] px-4 md:px-6">
          <h2 id="features-title" className="text-center">
            {t("landing.featuresTitle")}
          </h2>
          <Divider />
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <Feature
              icon={<BookMarked className="size-7" />}
              title={t("landing.features.wantedTitle")}
              body={t("landing.features.wantedBody")}
            />
            <Feature
              icon={<Library className="size-7" />}
              title={t("landing.features.lendingTitle")}
              body={t("landing.features.lendingBody")}
            />
            <Feature
              icon={<Shield className="size-7" />}
              title={t("landing.features.crestTitle")}
              body={t("landing.features.crestBody")}
            />
            <Feature
              icon={<ScrollText className="size-7" />}
              title={t("landing.features.talesTitle")}
              body={t("landing.features.talesBody")}
            />
          </ul>
        </div>
      </section>

      <section aria-labelledby="trust-title" className="px-4 pb-16 md:px-6">
        <Card featured className="mx-auto flex max-w-3xl flex-col gap-3 text-center">
          <h2 id="trust-title" className="text-2xl md:text-3xl">
            {t("landing.trustTitle")}
          </h2>
          <p className="mx-auto max-w-(--reading-width) text-ink-muted text-lg">
            {t("landing.trustBody")}
          </p>
        </Card>
      </section>

      <section aria-labelledby="closing-title" className="bg-surface py-16 text-center">
        <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4">
          <h2 id="closing-title">{t("landing.closingTitle")}</h2>
          <p className="text-ink-muted">{t("landing.closingBody")}</p>
          <Link to="/login" className={buttonClasses("primary", "lg", "no-underline")}>
            <Camera aria-hidden="true" className="size-5" />
            {t("landing.primaryCta")}
          </Link>
        </div>
      </section>
    </>
  );
}

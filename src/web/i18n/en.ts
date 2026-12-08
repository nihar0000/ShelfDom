/**
 * Every user-facing string (SPEC.md §3.8 rule 6, §5.7). Canadian English.
 * Placeholders in braces are filled by `t()`.
 */
import { ERROR_MESSAGES_EN } from "../../shared/errors.ts";

export const en = {
  brand: {
    name: "Shelfdom",
    wordmark: "SHELFDOM",
    tagline: "Scan your shelf. Trade books nearby.",
    homeLink: "Shelfdom home",
  },
  meta: {
    titleSuffix: "Shelfdom",
    landingTitle: "Shelfdom · Scan your shelf. Trade books nearby.",
    landingDescription:
      "Photograph your bookshelf, build a digital library in seconds, and trade books with readers near you in Canada.",
  },
  common: {
    free: "Free",
    loading: "Loading…",
    saving: "Saving…",
    tryAgain: "Try again",
    close: "Close",
    required: "(required)",
    reference: "Reference: {requestId}",
    copyReference: "Copy reference",
    referenceCopied: "Reference copied",
    goHome: "Back to the front page",
  },
  a11y: {
    skipToContent: "Skip to main content",
    mainNavigation: "Main",
    footerNavigation: "Footer",
    pageLoaded: "{title}",
    notifications: "Notifications",
    notificationsUnread: "Notifications, {count} unread",
    unreadBadge: "{count} unread",
  },
  nav: {
    explore: "Explore",
    howItWorks: "How it works",
    signIn: "Sign in",
    join: "Join",
    home: "Home",
    library: "Library",
    scan: "Scan",
    messages: "Messages",
    settings: "Settings",
    about: "About",
    safety: "Safety",
    guidelines: "Guidelines",
    terms: "Terms",
    privacy: "Privacy",
    contact: "Contact",
  },
  footer: {
    attributions:
      "Book data from Open Library. Postal area data © GeoNames, licensed under CC BY 4.0.",
    madeIn: "Made for readers in Canada.",
    copyright: "© {year} Shelfdom",
  },
  theme: {
    legend: "Theme",
    light: "Parchment (light)",
    dark: "Candlelight (dark)",
    system: "Match my device",
  },
  landing: {
    eyebrow: "A reading room for your whole collection",
    heroTitle: "Scan your shelf. Trade books nearby.",
    heroBody:
      "Photograph a bookshelf and Shelfdom reads the spines, builds your library and shows which of your books readers near you are hunting for.",
    primaryCta: "Scan your shelf",
    secondaryCta: "Browse books nearby",
    stepsTitle: "How Shelfdom works",
    steps: {
      scanTitle: "Scan a shelf",
      scanBody:
        "Take one photo. We read the spines and match each book, ready for you to check over.",
      listTitle: "List what you'll part with",
      listBody:
        "Mark books open to offers or set a price, and see how many readers nearby want each one.",
      tradeTitle: "Meet and trade in person",
      tradeBody:
        "Agree on an offer, meet somewhere public, and pay in cash or by Interac e-Transfer. No fees.",
    },
    featuresTitle: "More than a marketplace",
    features: {
      wantedTitle: "Wanted lists",
      wantedBody:
        "Tell us what you're hunting for and we'll let you know when a copy appears nearby.",
      lendingTitle: "Lending tracker",
      lendingBody: "Remember who borrowed what, with gentle reminders when a book is due home.",
      crestTitle: "Your Crest",
      crestBody: "Earn a heraldic crest that reflects how rare and remarkable your collection is.",
      talesTitle: "Tales",
      talesBody:
        "Hear the story behind a book: how it came to be, and what makes it worth keeping.",
    },
    trustTitle: "Built for trust",
    trustBody:
      "Shelfdom is for adults in Canada. Shelf photos are never stored, your location is kept only as the first three characters of your postal code, and every trade happens face to face.",
    closingTitle: "Your shelves await",
    closingBody: "Bring your books together in one place, then find them new homes.",
  },
  notFound: {
    title: "Page not found",
    heading: "This page has wandered off the shelf",
    body: "We couldn't find the page you were looking for. It may have moved, or the link may be mistyped.",
  },
  offline: {
    title: "Offline",
    heading: "You're offline",
    body: "Your shelves will be here when you're back. Check your connection and try again.",
  },
  errorBoundary: {
    title: "Something went wrong",
    heading: "Something went wrong",
    body: "Something went wrong on our side. Please try again.",
  },
  errors: ERROR_MESSAGES_EN,
} as const;

export type Messages = typeof en;

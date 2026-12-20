/**
 * Client routes (SPEC.md §2.1). Public pages are bundled; auth, onboarding and
 * member pages load as lazy chunks behind the §2.1 redirect rules. The same
 * route objects drive `scripts/prerender.tsx`.
 */
import { Outlet, type RouteObject } from "react-router";
import { PublicShell } from "./components/layout/public-shell.tsx";
import { RouteAnnouncer } from "./components/layout/route-announcer.tsx";
import { RouteError } from "./components/layout/route-error.tsx";
import { LandingPage } from "./pages/landing.tsx";
import { NotFoundPage } from "./pages/not-found.tsx";
import { OfflinePage } from "./pages/offline.tsx";

const guards = () => import("./components/layout/route-guards.tsx");

function RootLayout() {
  return (
    <>
      <Outlet />
      <RouteAnnouncer />
    </>
  );
}

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      {
        element: <PublicShell />,
        children: [
          { index: true, element: <LandingPage /> },
          { path: "offline", element: <OfflinePage /> },
          {
            path: "how-it-works",
            lazy: async () => ({
              Component: (await import("./pages/how-it-works.tsx")).HowItWorksPage,
            }),
          },
          {
            path: "safety",
            lazy: async () => ({ Component: (await import("./pages/safety.tsx")).SafetyPage }),
          },
          {
            path: "about",
            lazy: async () => ({ Component: (await import("./pages/about.tsx")).AboutPage }),
          },
          {
            path: "terms",
            lazy: async () => ({ Component: (await import("./pages/terms.tsx")).TermsPage }),
          },
          {
            path: "privacy",
            lazy: async () => ({ Component: (await import("./pages/privacy.tsx")).PrivacyPage }),
          },
          {
            path: "guidelines",
            lazy: async () => ({
              Component: (await import("./pages/guidelines.tsx")).GuidelinesPage,
            }),
          },
          {
            path: "contact",
            lazy: async () => ({ Component: (await import("./pages/contact.tsx")).ContactPage }),
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      {
        path: "login",
        lazy: async () => ({ Component: (await import("./pages/login.tsx")).LoginPage }),
      },
      {
        path: "auth/verify",
        lazy: async () => ({ Component: (await import("./pages/auth-verify.tsx")).AuthVerifyPage }),
      },
      {
        path: "auth/error",
        lazy: async () => ({ Component: (await import("./pages/auth-error.tsx")).AuthErrorPage }),
      },
      {
        lazy: async () => ({ Component: (await guards()).PendingRoute }),
        children: [
          {
            path: "onboarding",
            lazy: async () => ({
              Component: (await import("./pages/onboarding.tsx")).OnboardingPage,
            }),
          },
          {
            path: "onboarding/quebec",
            lazy: async () => ({
              Component: (await import("./pages/onboarding-quebec.tsx")).OnboardingQuebecPage,
            }),
          },
        ],
      },
      {
        lazy: async () => ({ Component: (await guards()).MemberRoute }),
        children: [
          {
            path: "home",
            lazy: async () => ({ Component: (await import("./pages/home.tsx")).HomePage }),
          },
          {
            path: "library",
            lazy: async () => ({ Component: (await import("./pages/library.tsx")).LibraryPage }),
          },
          {
            path: "library/:copyId",
            lazy: async () => ({
              Component: (await import("./pages/copy-detail.tsx")).CopyDetailPage,
            }),
          },
          {
            path: "scan",
            lazy: async () => ({ Component: (await import("./pages/scan.tsx")).ScanPage }),
          },
          {
            path: "scan/:scanId",
            lazy: async () => ({
              Component: (await import("./pages/scan-review.tsx")).ScanReviewPage,
            }),
          },
          {
            path: "scans",
            lazy: async () => ({ Component: (await import("./pages/scans.tsx")).ScansPage }),
          },
          {
            path: "add",
            lazy: async () => ({ Component: (await import("./pages/add.tsx")).AddPage }),
          },
          {
            path: "check",
            lazy: async () => ({ Component: (await import("./pages/check.tsx")).CheckPage }),
          },
          {
            path: "wanted",
            lazy: async () => ({
              Component: (await import("./pages/wanted.tsx")).WantedPage,
            }),
          },
          {
            path: "wanted/:wantedId",
            lazy: async () => ({
              Component: (await import("./pages/wanted-detail.tsx")).WantedDetailPage,
            }),
          },
          {
            path: "offers",
            lazy: async () => ({
              Component: (await import("./pages/offers.tsx")).OffersPage,
            }),
          },
          {
            path: "crest",
            lazy: async () => ({
              Component: (await import("./pages/crest.tsx")).CrestPage,
            }),
          },
          {
            path: "loans",
            lazy: async () => ({
              Component: (await import("./pages/loans.tsx")).LoansPage,
            }),
          },
          {
            path: "offers/:offerId",
            lazy: async () => ({
              Component: (await import("./pages/offer-detail.tsx")).OfferDetailPage,
            }),
          },
          {
            path: "trades/:tradeId",
            lazy: async () => ({
              Component: (await import("./pages/trade.tsx")).TradePage,
            }),
          },
          {
            path: "messages",
            lazy: async () => ({
              Component: (await import("./pages/messages.tsx")).MessagesPage,
            }),
          },
          {
            path: "messages/:conversationId",
            lazy: async () => ({
              Component: (await import("./pages/conversation.tsx")).ConversationPage,
            }),
          },
          {
            path: "saved",
            lazy: async () => ({
              Component: (await import("./pages/saved.tsx")).SavedPage,
            }),
          },
          {
            path: "notifications",
            lazy: async () => ({
              Component: (await import("./pages/notifications.tsx")).NotificationsPage,
            }),
          },
          {
            path: "settings/notifications",
            lazy: async () => ({
              Component: (await import("./pages/settings/notifications.tsx"))
                .NotificationSettingsPage,
            }),
          },
          {
            path: "settings/privacy",
            lazy: async () => ({
              Component: (await import("./pages/settings/privacy.tsx")).PrivacySettingsPage,
            }),
          },
          {
            path: "settings/profile",
            lazy: async () => ({
              Component: (await import("./pages/settings/profile.tsx")).ProfileSettingsPage,
            }),
          },
          {
            path: "settings/location",
            lazy: async () => ({
              Component: (await import("./pages/settings/location.tsx")).LocationSettingsPage,
            }),
          },
        ],
      },
      {
        // Book, explore, listing and profile pages are public; members see them inside the AppShell (§2.1).
        lazy: async () => ({ Component: (await guards()).EveryoneLayout }),
        children: [
          {
            path: "explore",
            lazy: async () => ({
              Component: (await import("./pages/explore.tsx")).ExplorePage,
            }),
          },
          {
            path: "l/:copyId",
            lazy: async () => ({
              Component: (await import("./pages/listing.tsx")).ListingPage,
            }),
          },
          {
            path: "u/:handle",
            lazy: async () => ({
              Component: (await import("./pages/profile.tsx")).ProfilePage,
            }),
          },
          {
            path: "b/:workId/:slug?",
            lazy: async () => ({ Component: (await import("./pages/book.tsx")).BookPage }),
          },
        ],
      },
      {
        // Admin (§2.1 rule 4): everyone else gets the 404 page.
        path: "admin",
        lazy: async () => ({ Component: (await guards()).AdminRoute }),
        children: [
          {
            index: true,
            lazy: async () => ({
              Component: (await import("./pages/admin/index.tsx")).AdminMetricsPage,
            }),
          },
          {
            path: "reports",
            lazy: async () => ({
              Component: (await import("./pages/admin/reports.tsx")).AdminReportsPage,
            }),
          },
          {
            path: "reports/:reportId",
            lazy: async () => ({
              Component: (await import("./pages/admin/report-detail.tsx")).AdminReportDetailPage,
            }),
          },
          {
            path: "users/:userId",
            lazy: async () => ({
              Component: (await import("./pages/admin/user.tsx")).AdminUserPage,
            }),
          },
        ],
      },
      {
        // Settings index, data and security: pending, member and suspended (§2.1).
        lazy: async () => ({ Component: (await guards()).SessionRoute }),
        children: [
          {
            path: "settings",
            lazy: async () => ({
              Component: (await import("./pages/settings/index.tsx")).SettingsIndexPage,
            }),
          },
          {
            path: "settings/data",
            lazy: async () => ({
              Component: (await import("./pages/settings/data.tsx")).DataSettingsPage,
            }),
          },
          {
            path: "settings/security",
            lazy: async () => ({
              Component: (await import("./pages/settings/security.tsx")).SecuritySettingsPage,
            }),
          },
        ],
      },
    ],
  },
];

/**
 * Member, auth and admin route prefixes from §2.1: never indexed (§7.4). Used for
 * robots.txt; pages also render `noindex` themselves.
 */
export const NOINDEX_PATHS = [
  "/login",
  "/auth/",
  "/onboarding",
  "/home",
  "/library",
  "/scan",
  "/scans",
  "/add",
  "/check",
  "/wanted",
  "/offers",
  "/trades/",
  "/messages",
  "/loans",
  "/saved",
  "/notifications",
  "/crest",
  "/settings",
  "/admin",
  "/offline",
] as const;

/** Paths pre-rendered to static HTML at build time (§7.1). */
export const PRERENDERED_PATHS = [
  "/",
  "/how-it-works",
  "/safety",
  "/about",
  "/terms",
  "/privacy",
  "/guidelines",
  "/contact",
] as const;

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
        // Book pages are public; members see them inside the AppShell (§2.1).
        lazy: async () => ({ Component: (await guards()).EveryoneLayout }),
        children: [
          {
            path: "b/:workId/:slug?",
            lazy: async () => ({ Component: (await import("./pages/book.tsx")).BookPage }),
          },
        ],
      },
      {
        // Settings index and security: pending, member and suspended (§2.1).
        lazy: async () => ({ Component: (await guards()).SessionRoute }),
        children: [
          {
            path: "settings",
            lazy: async () => ({
              Component: (await import("./pages/settings/index.tsx")).SettingsIndexPage,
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
export const PRERENDERED_PATHS = ["/"] as const;

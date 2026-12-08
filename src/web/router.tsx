/**
 * Client routes (SPEC.md §2.1). M1 ships the landing, offline and not-found
 * pages; each milestone adds its routes here (member routes as lazy chunks).
 * The same route objects drive `scripts/prerender.tsx`.
 */
import { Outlet, type RouteObject } from "react-router";
import { PublicShell } from "./components/layout/public-shell.tsx";
import { RouteAnnouncer } from "./components/layout/route-announcer.tsx";
import { RouteError } from "./components/layout/route-error.tsx";
import { LandingPage } from "./pages/landing.tsx";
import { NotFoundPage } from "./pages/not-found.tsx";
import { OfflinePage } from "./pages/offline.tsx";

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

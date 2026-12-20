/**
 * Browser entry. Pre-rendered pages (§7.1) are hydrated; every other path gets a
 * fresh client render (the SPA fallback serves the landing HTML for them, so it
 * is cleared first).
 */
import "./styles/base.css";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { createBrowserRouter, matchRoutes } from "react-router";
import { App } from "./app.tsx";
import { captureInstallPrompt } from "./hooks/use-install-prompt.ts";
import { initSentry } from "./lib/sentry.ts";
import { registerServiceWorker } from "./lib/service-worker.ts";
import { routes } from "./router.tsx";

initSentry();
captureInstallPrompt();
// FR-PWA-01/02: the service worker serves the offline shell to every visitor in production builds.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void registerServiceWorker().catch(() => undefined);
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

const prerendered = container.dataset.prerendered === window.location.pathname;
if (prerendered) {
  // Load lazy route modules before hydrating, so the first render matches the
  // pre-rendered HTML instead of an empty fallback.
  await Promise.all(
    (matchRoutes(routes, window.location) ?? []).map(async ({ route }) => {
      if (typeof route.lazy !== "function") return;
      Object.assign(route, { ...(await route.lazy()), lazy: undefined });
    }),
  );
}

const router = createBrowserRouter(routes);
const app = (
  <StrictMode>
    <App router={router} />
  </StrictMode>
);

if (prerendered) {
  hydrateRoot(container, app);
} else {
  container.replaceChildren();
  createRoot(container).render(app);
}

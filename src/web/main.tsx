/**
 * Browser entry. Pre-rendered pages (§7.1) are hydrated; every other path gets a
 * fresh client render (the SPA fallback serves the landing HTML for them, so it
 * is cleared first).
 */
import "./styles/base.css";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { App } from "./app.tsx";
import { routes } from "./router.tsx";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

const router = createBrowserRouter(routes);
const app = (
  <StrictMode>
    <App router={router} />
  </StrictMode>
);

if (container.dataset.prerendered === window.location.pathname) {
  hydrateRoot(container, app);
} else {
  container.replaceChildren();
  createRoot(container).render(app);
}

/**
 * Service worker registration (SPEC.md §5.9). Kept apart from the push module so
 * the entry bundle can register the worker without loading the API client.
 */

/** In development Vite serves the TypeScript source as a module worker. */
const SW_URL = import.meta.env.DEV ? "/sw.ts" : "/sw.js";

export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register(SW_URL, {
    scope: "/",
    type: import.meta.env.DEV ? "module" : "classic",
  });
}

/**
 * Service worker: Web Push (SPEC.md FR-NOTIF-02, §4.9). Pushes are empty; on
 * each one the worker fetches the newest unread notification and shows it.
 * Precaching and offline support join this file in M6.
 */

// Minimal service-worker types: the web tsconfig uses the DOM library, whose
// global `self` is a Window, so the worker scope is declared locally.
interface ExtendableEventLike extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface NotificationEventLike extends ExtendableEventLike {
  notification: Notification & { data?: { href?: string } };
}
interface WindowClientLike {
  url: string;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
}
interface ServiceWorkerScope {
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll(options: {
      type: "window";
      includeUncontrolled: boolean;
    }): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
    claim(): Promise<void>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(
    type: "install" | "activate" | "push",
    listener: (event: ExtendableEventLike) => void,
  ): void;
  addEventListener(
    type: "notificationclick",
    listener: (event: NotificationEventLike) => void,
  ): void;
}

const sw = self as unknown as ServiceWorkerScope;

interface LatestNotification {
  id: string;
  title: string;
  body: string;
  href: string;
}

async function latestUnread(): Promise<LatestNotification | null> {
  const res = await fetch("/api/v1/notifications?unreadOnly=true&limit=1", {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;
  const page = (await res.json()) as { items?: LatestNotification[] };
  return page.items?.[0] ?? null;
}

async function showLatest(): Promise<void> {
  const latest = await latestUnread().catch(() => null);
  // Browsers require a visible notification for every push; fall back to a generic one.
  await sw.registration.showNotification(latest?.title ?? "Shelfdom", {
    body: latest?.body ?? "You have new activity.",
    tag: latest?.id ?? "shelfdom",
    icon: "/icons/icon-192.png",
    data: { href: latest?.href ?? "/notifications" },
  });
}

async function openHref(href: string): Promise<void> {
  const target = new URL(href, sw.registration.scope).href;
  const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  const existing = windows[0];
  if (existing) {
    await existing.navigate(target);
    await existing.focus();
    return;
  }
  await sw.clients.openWindow(target);
}

sw.addEventListener("install", (event) => event.waitUntil(sw.skipWaiting()));
sw.addEventListener("activate", (event) => event.waitUntil(sw.clients.claim()));
sw.addEventListener("push", (event) => event.waitUntil(showLatest()));
sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href ?? "/notifications";
  // Only same-origin paths are opened.
  event.waitUntil(openHref(href.startsWith("/") ? href : "/notifications"));
});

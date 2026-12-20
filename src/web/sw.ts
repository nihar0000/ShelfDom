/**
 * Service worker (SPEC.md §5.9, FR-PWA-01 to 03, FR-NOTIF-02, §4.9).
 * - Precache: app shell, CSS, preloaded fonts, pre-rendered static pages and
 *   `/offline` (list written into the built sw.js by scripts/prerender.tsx).
 * - Runtime: hashed `/assets/*` cache-first; cover images stale-while-revalidate
 *   (300 entries, 30 days); API network only. Offline navigations fall back to
 *   a cached page or the app shell; nothing is queued offline.
 * - Updates: a new worker waits until the app asks it to take over.
 * - Push: pushes are empty; the worker fetches the newest unread notification.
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
interface FetchEventLike extends ExtendableEventLike {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
interface MessageEventLike extends ExtendableEventLike {
  data: unknown;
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
  addEventListener(type: "fetch", listener: (event: FetchEventLike) => void): void;
  addEventListener(type: "message", listener: (event: MessageEventLike) => void): void;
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

// ------------------------------------------------------------------ caching

/** Set by a line scripts/prerender.tsx prepends to the built sw.js (empty in development). */
const PRECACHE: string[] =
  (self as unknown as { __SHELFDOM_PRECACHE__?: string[] }).__SHELFDOM_PRECACHE__ ?? [];
const SHELL_CACHE = `shelfdom-shell-${hashOf(PRECACHE.join("|"))}`;
const ASSET_CACHE = "shelfdom-assets";
const COVER_CACHE = "shelfdom-covers";
const COVER_TIMES = "shelfdom-cover-times";
const COVER_MAX_ENTRIES = 300;
const COVER_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const STATIC_PAGES = new Set(PRECACHE.filter((url) => !url.includes(".")));
const PRECACHED_FILES = new Set(PRECACHE.filter((url) => url.includes(".")));
// Static responses vary on Origin (module scripts send it, precache fetches don't);
// these same-origin files are identical either way.
const MATCH = { ignoreVary: true } as const;

/** Small stable string hash (FNV-1a) for cache names. */
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

async function precache(): Promise<void> {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(PRECACHE);
}

async function dropOldShells(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith("shelfdom-shell-") && name !== SHELL_CACHE)
      .map((name) => caches.delete(name)),
  );
}

/** Hashed build assets and precached files: serve from cache, else fetch and keep. */
async function cacheFirst(request: Request): Promise<Response> {
  const cached = await caches.match(request, MATCH);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(ASSET_CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

/** FR-PWA-03: covers stale-while-revalidate, at most 300 entries for 30 days. */
async function coverStaleWhileRevalidate(event: FetchEventLike): Promise<Response> {
  const { request } = event;
  const [covers, times] = await Promise.all([caches.open(COVER_CACHE), caches.open(COVER_TIMES)]);
  const [cached, stamp] = await Promise.all([covers.match(request), times.match(request.url)]);
  const fresh = stamp ? Date.now() - Number(await stamp.text()) < COVER_MAX_AGE_MS : false;
  const update = fetch(request).then(async (response) => {
    // Covers load as no-cors images, so responses may be opaque (status 0).
    if (response.ok || response.type === "opaque") {
      await covers.put(request, response.clone());
      await times.put(request.url, new Response(String(Date.now())));
      await trimCovers(covers, times);
    }
    return response;
  });
  if (cached && fresh) {
    event.waitUntil(update.catch(() => undefined));
    return cached;
  }
  return update.catch(() => cached ?? Response.error());
}

async function trimCovers(covers: Cache, times: Cache): Promise<void> {
  const keys = await covers.keys();
  // Cache keys keep insertion order, so the oldest entries come first.
  const excess = keys.slice(0, Math.max(0, keys.length - COVER_MAX_ENTRIES));
  await Promise.all(excess.flatMap((key) => [covers.delete(key), times.delete(key.url)]));
}

/**
 * FR-PWA-02: network first. Offline, a pre-rendered page comes from the cache;
 * any other route gets the app shell, which renders the route's offline state.
 */
async function navigation(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const path = new URL(request.url).pathname;
    const fallback =
      (STATIC_PAGES.has(path) ? await caches.match(path, MATCH) : undefined) ??
      (await caches.match("/", MATCH));
    if (fallback) return fallback;
    throw error;
  }
}

sw.addEventListener("install", (event) => event.waitUntil(precache()));
sw.addEventListener("activate", (event) =>
  event.waitUntil(dropOldShells().then(() => sw.clients.claim())),
);
// §5.9 updates: the app asks the waiting worker to take over after "Refresh".
sw.addEventListener("message", (event) => {
  if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") {
    event.waitUntil(sw.skipWaiting());
  }
});
sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === new URL(sw.registration.scope).origin;
  if (sameOrigin && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/go/"))) return;
  if (request.mode === "navigate") {
    event.respondWith(navigation(request));
  } else if (
    sameOrigin &&
    (url.pathname.startsWith("/assets/") || PRECACHED_FILES.has(url.pathname))
  ) {
    event.respondWith(cacheFirst(request));
  } else if (!sameOrigin && request.destination === "image") {
    event.respondWith(coverStaleWhileRevalidate(event));
  }
});
sw.addEventListener("push", (event) => event.waitUntil(showLatest()));
sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href ?? "/notifications";
  // Only same-origin paths are opened.
  event.waitUntil(openHref(href.startsWith("/") ? href : "/notifications"));
});

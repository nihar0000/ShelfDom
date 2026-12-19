/**
 * Web Push opt-in (SPEC.md FR-NOTIF-02, FR-NOTIF-06, §4.7.14). The service
 * worker at `/sw.js` receives empty pushes; this module registers it and
 * manages the subscription.
 */
import { api } from "./api.ts";

export type PushSupport = "supported" | "unsupported" | "ios-needs-install";

/** In development Vite serves the TypeScript source as a module worker. */
const SW_URL = import.meta.env.DEV ? "/sw.ts" : "/sw.js";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const supported =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (supported) return "supported";
  // FR-NOTIF-06: iOS exposes push only to the installed PWA.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  return ios ? "ios-needs-install" : "unsupported";
}

export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register(SW_URL, {
    scope: "/",
    type: import.meta.env.DEV ? "module" : "classic",
  });
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeKey(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "supported") return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Ask permission, subscribe and register the endpoint with the server. */
export async function enablePush(vapidPublicKey: string): Promise<"enabled" | "denied"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  const registration = await registerServiceWorker();
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(vapidPublicKey),
    }));
  await api("/push/subscriptions", {
    method: "POST",
    body: {
      endpoint: subscription.endpoint,
      keys: {
        p256dh: encodeKey(subscription.getKey("p256dh")),
        auth: encodeKey(subscription.getKey("auth")),
      },
    },
  });
  return "enabled";
}

export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api("/push/subscriptions", { method: "DELETE", body: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}

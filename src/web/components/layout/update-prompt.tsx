/**
 * §5.9 updates: a new service worker waits; the app shows "A new version is
 * ready. Refresh." and, on Refresh, lets the new worker take over and reloads.
 */
import { useEffect, useState } from "react";
import { t } from "../../i18n/t.ts";
import { Button } from "../ui/button.tsx";

export function UpdatePrompt() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let active = true;
    // Only an update counts: the first install has no controller yet.
    const offer = (worker: ServiceWorker | null) => {
      if (active && worker && navigator.serviceWorker.controller) setWaiting(worker);
    };
    void navigator.serviceWorker.ready.then((registration) => {
      offer(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed") offer(worker);
        });
      });
    });
    return () => {
      active = false;
    };
  }, []);

  if (!waiting) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 shadow-lg md:bottom-6"
    >
      <p className="text-ink text-sm">{t("update.ready")}</p>
      <Button
        size="sm"
        onClick={() => {
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            () => window.location.reload(),
            {
              once: true,
            },
          );
          waiting.postMessage({ type: "SKIP_WAITING" });
        }}
      >
        {t("update.refresh")}
      </Button>
    </div>
  );
}

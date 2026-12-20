/**
 * FR-PWA-01 install prompt: offered from the member's second session (counted
 * per browser); after a dismissal it stays away for 30 days. `main.tsx` calls
 * `captureInstallPrompt()` at startup because the browser's
 * `beforeinstallprompt` event can fire before the member shell has loaded.
 */
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const SESSIONS_KEY = "shelfdom.sessions";
const COUNTED_KEY = "shelfdom.sessionCounted";
const DISMISSED_KEY = "shelfdom.installDismissedAt";
export const INSTALL_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const CHANGE = "shelfdom:install-prompt";

let deferred: BeforeInstallPromptEvent | null = null;
let sessions = 0;

/** Count this browser session once and keep the browser's install event for later. */
export function captureInstallPrompt(): void {
  try {
    sessions = Number(localStorage.getItem(SESSIONS_KEY) ?? "0");
    if (sessionStorage.getItem(COUNTED_KEY) === null) {
      sessions += 1;
      localStorage.setItem(SESSIONS_KEY, String(sessions));
      sessionStorage.setItem(COUNTED_KEY, "1");
    }
  } catch {
    // Storage blocked (private mode): never prompt.
    sessions = 0;
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    // Hold the browser's own banner; the app offers installing when it's eligible.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    window.dispatchEvent(new Event(CHANGE));
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    window.dispatchEvent(new Event(CHANGE));
  });
}

function snoozed(now: number): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY) ?? "0");
    return at > 0 && now - at < INSTALL_SNOOZE_MS;
  } catch {
    return true;
  }
}

function snooze(now: number): void {
  try {
    localStorage.setItem(DISMISSED_KEY, String(now));
  } catch {
    // Nothing to remember it in; the prompt just won't come back this session.
  }
}

export interface InstallPrompt {
  canInstall: boolean;
  install: () => Promise<void>;
  dismiss: () => void;
}

export function useInstallPrompt(now: () => number = Date.now): InstallPrompt {
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(deferred);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const sync = () => setEvent(deferred);
    window.addEventListener(CHANGE, sync);
    return () => window.removeEventListener(CHANGE, sync);
  }, []);

  const eligible = event !== null && !hidden && sessions >= 2 && !snoozed(now());
  return {
    canInstall: eligible,
    install: async () => {
      if (!event) return;
      await event.prompt();
      const { outcome } = await event.userChoice;
      if (outcome === "dismissed") snooze(now());
      deferred = null;
      setHidden(true);
    },
    dismiss: () => {
      snooze(now());
      setHidden(true);
    },
  };
}

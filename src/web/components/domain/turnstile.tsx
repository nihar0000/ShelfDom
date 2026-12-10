/**
 * Cloudflare Turnstile widget for the sign-in form (SPEC.md §4.9, FR-AUTH-05),
 * action `magic_link`. The script loads once, on demand, from the origin the
 * CSP allows. Change `resetKey` to get a fresh token after a failed attempt.
 */
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t.ts";

interface TurnstileApi {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme: "auto";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile"));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile"));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

export interface TurnstileProps {
  siteKey: string;
  onToken: (token: string | null) => void;
  resetKey?: number;
}

export function Turnstile({ siteKey, onToken, resetKey = 0 }: TurnstileProps) {
  const container = useRef<HTMLDivElement>(null);
  const tokenCallback = useRef(onToken);
  tokenCallback.current = onToken;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey re-renders the widget on purpose.
  useEffect(() => {
    let widgetId: string | null = null;
    let cancelled = false;
    tokenCallback.current(null);
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !container.current) return;
        widgetId = turnstile.render(container.current, {
          sitekey: siteKey,
          action: "magic_link",
          theme: "auto",
          callback: (token) => tokenCallback.current(token),
          "expired-callback": () => tokenCallback.current(null),
          "error-callback": () => tokenCallback.current(null),
        });
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey, resetKey]);

  return (
    <div className="flex min-h-[65px] flex-col gap-1">
      <div ref={container} />
      {status === "loading" ? (
        <p className="text-ink-muted text-sm">{t("login.turnstileLoading")}</p>
      ) : null}
      {status === "error" ? (
        <p role="alert" className="font-medium text-danger text-sm">
          {t("login.turnstileError")}
        </p>
      ) : null}
    </div>
  );
}

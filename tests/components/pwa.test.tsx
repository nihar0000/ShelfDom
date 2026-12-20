/**
 * PWA behaviour in the app (SPEC.md §5.9, FR-PWA-01, FR-PWA-02): the install
 * prompt's session and snooze rules, the "new version" prompt, and the offline
 * states. The service worker itself is covered by the Chromium E2E PWA test.
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../src/web/app.tsx";
import { QueryError } from "../../src/web/components/layout/page-states.tsx";
import { RouteError } from "../../src/web/components/layout/route-error.tsx";
import { UpdatePrompt } from "../../src/web/components/layout/update-prompt.tsx";
import { ApiError } from "../../src/web/lib/api.ts";

const DAY = 24 * 60 * 60 * 1000;

/** A fresh install-prompt module (its session count and captured event are module state). */
async function installModules() {
  vi.resetModules();
  const hook = await import("../../src/web/hooks/use-install-prompt.ts");
  const { InstallPrompt } = await import("../../src/web/components/domain/install-prompt.tsx");
  return { ...hook, InstallPrompt };
}

function fireInstallEvent(outcome: "accepted" | "dismissed" = "accepted") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(navigator, "onLine");
});

describe("FR-PWA-01 install prompt", () => {
  it("FR-PWA-01 stays hidden in the first session even when the browser offers installing", async () => {
    const { captureInstallPrompt, InstallPrompt } = await installModules();
    captureInstallPrompt();
    render(<InstallPrompt />);
    const event = fireInstallEvent();
    expect(event.defaultPrevented).toBe(true);
    expect(screen.queryByRole("heading", { name: "Install Shelfdom" })).toBeNull();
  });

  it("FR-PWA-01 appears from the second session and installs on request", async () => {
    localStorage.setItem("shelfdom.sessions", "1");
    const { captureInstallPrompt, InstallPrompt } = await installModules();
    captureInstallPrompt();
    render(<InstallPrompt />);
    const event = fireInstallEvent("accepted");
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("heading", { name: "Install Shelfdom" })).toBeNull();
    expect(localStorage.getItem("shelfdom.installDismissedAt")).toBeNull();
  });

  it("FR-PWA-01 'Not now' hides it for 30 days", async () => {
    localStorage.setItem("shelfdom.sessions", "1");
    const { captureInstallPrompt, InstallPrompt, INSTALL_SNOOZE_MS } = await installModules();
    expect(INSTALL_SNOOZE_MS).toBe(30 * DAY);
    captureInstallPrompt();
    const { unmount } = render(<InstallPrompt />);
    fireInstallEvent();
    await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("heading", { name: "Install Shelfdom" })).toBeNull();
    unmount();

    // A later session within 30 days: still hidden.
    sessionStorage.clear();
    const later = await installModules();
    later.captureInstallPrompt();
    render(<later.InstallPrompt />);
    fireInstallEvent();
    expect(screen.queryByRole("heading", { name: "Install Shelfdom" })).toBeNull();
  });

  it("FR-PWA-01 returns once the 30 days have passed", async () => {
    localStorage.setItem("shelfdom.sessions", "4");
    localStorage.setItem("shelfdom.installDismissedAt", String(Date.now() - 31 * DAY));
    const { captureInstallPrompt, InstallPrompt } = await installModules();
    captureInstallPrompt();
    render(<InstallPrompt />);
    fireInstallEvent();
    expect(await screen.findByRole("heading", { name: "Install Shelfdom" })).toBeVisible();
  });
});

describe("§5.9 update prompt", () => {
  it("§5.9 offers Refresh when a new worker waits, and tells it to take over", async () => {
    const waiting = { postMessage: vi.fn() };
    const listeners: Record<string, () => void> = {};
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: {},
        ready: Promise.resolve({ waiting, addEventListener: vi.fn() }),
        addEventListener: (type: string, listener: () => void) => {
          listeners[type] = listener;
        },
      },
    });
    render(<UpdatePrompt />);
    expect(await screen.findByText("A new version is ready.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(listeners.controllerchange).toBeTypeOf("function");
  });

  it("§5.9 says nothing on the first install (no controlling worker yet)", async () => {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: null,
        ready: Promise.resolve({ waiting: { postMessage: vi.fn() }, addEventListener: vi.fn() }),
      },
    });
    render(<UpdatePrompt />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText("A new version is ready.")).toBeNull();
  });
});

describe("FR-PWA-02 offline states", () => {
  it("FR-PWA-02 an API-backed screen shows the offline state on a network error", () => {
    render(<QueryError error={new ApiError("NETWORK", "offline", 0)} onRetry={() => {}} />);
    expect(screen.getByRole("heading", { name: "You're offline" })).toBeVisible();
    expect(screen.queryByText(/Reference:/)).toBeNull();
  });

  it("FR-PWA-02 a route that can't load offline shows the offline state", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const router = createMemoryRouter([
      {
        path: "/",
        loader: () => {
          throw new TypeError("Failed to fetch dynamically imported module");
        },
        element: <p>never</p>,
        errorElement: <RouteError />,
      },
    ]);
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "You're offline" })).toBeVisible();
  });
});

/** FR-NOTIF-02 contextual push prompt: once per device, only when push can work. */
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../src/web/app.tsx";
import { PushPrompt, requestPushPrompt } from "../../src/web/components/domain/push-prompt.tsx";
import { PUBLIC_CONFIG, stubApi } from "./api-stub.ts";

function stubPush(permission: NotificationPermission) {
  vi.stubGlobal("Notification", { permission, requestPermission: vi.fn() });
  vi.stubGlobal("PushManager", class {});
  Object.defineProperty(navigator, "serviceWorker", { value: {}, configurable: true });
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

const withKey = (key: string) =>
  stubApi(null, (call) =>
    call.path === "/config" ? { body: { ...PUBLIC_CONFIG, vapidPublicKey: key } } : undefined,
  );

async function renderPrompt() {
  render(
    <AppProviders>
      <PushPrompt />
    </AppProviders>,
  );
  // Let the config query settle.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("FR-NOTIF-02 PushPrompt", () => {
  it("FR-NOTIF-02 shows once after a request, then never again", async () => {
    stubPush("default");
    withKey("BPublicKey");
    await renderPrompt();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => requestPushPrompt());
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Not now" }).click());
    act(() => requestPushPrompt());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("FR-NOTIF-02 stays quiet when permission was already decided or push isn't configured", async () => {
    stubPush("denied");
    withKey("BPublicKey");
    await renderPrompt();
    act(() => requestPushPrompt());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("FR-NOTIF-02 stays quiet without a VAPID key", async () => {
    stubPush("default");
    withKey("");
    await renderPrompt();
    act(() => requestPushPrompt());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

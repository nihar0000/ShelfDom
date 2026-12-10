/**
 * A `fetch` stub for component tests: routes `METHOD /api/v1/path` to canned
 * JSON responses and records every call (test double; tests/ only).
 */
import { vi } from "vitest";
import type { Me } from "../../src/shared/schemas/me.ts";

export interface StubCall {
  method: string;
  path: string;
  body: unknown;
}

type Handler = (call: StubCall) => { status?: number; body?: unknown } | undefined;

export const PUBLIC_CONFIG = {
  turnstileSiteKey: "1x00000000000000000000AA",
  vapidPublicKey: "",
  affiliateEnabled: false,
  quebecSignupsEnabled: false,
  legal: { termsVersion: "2026-12-01", privacyVersion: "2026-12-01" },
  limits: { scansPerDay: 5, wantedMax: 50, priceMaxCents: 100000 },
};

export function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    id: "usr_01JEXAMPLE0000000000000000",
    handle: "ada_reads",
    displayName: "Ada Lovelace",
    areaLabel: "Downtown Toronto (CN Tower) area",
    memberSince: "2026-12-01T00:00:00.000Z",
    avatar: { kind: "crest", crestSeed: 42, photoUrl: null },
    rating: { average: null, count: 0 },
    tradesCompleted: 0,
    crestTier: null,
    email: "ada@example.com",
    status: "active",
    role: "member",
    fsa: "M5V",
    defaultRadiusKm: 25,
    profileVisibility: "members",
    shelfPublic: false,
    bio: null,
    plan: "free",
    useGooglePhoto: false,
    notifyPrefs: {
      push: { offers: true, messages: true, wanted: true, loans: true, trades: true },
      digest: true,
    },
    marketingOptIn: false,
    scanNoticeAcknowledged: false,
    limits: { scansPerDay: 5, scansUsedToday: 0, wantedMax: 50, wantedActive: 0 },
    handleChangeAvailableAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

export const PENDING_ME = makeMe({
  status: "pending_onboarding",
  handle: "",
  displayName: "",
  fsa: null,
  areaLabel: null,
});

export function apiError(status: number, code: string, message: string, details?: unknown) {
  return {
    status,
    body: {
      error: {
        code,
        message,
        requestId: "req_TEST",
        ...(details === undefined ? {} : { details }),
      },
    },
  };
}

/**
 * Stub the API. `session` is the signed-in account (null = visitor); `handler`
 * answers anything else, falling back to config and session defaults.
 */
export function stubApi(session: Me | null, handler: Handler = () => undefined) {
  const calls: StubCall[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      "http://localhost",
    );
    const call: StubCall = {
      method: init?.method ?? "GET",
      path: `${url.pathname.replace(/^\/api\/v1/, "")}${url.search}`,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const custom = handler(call);
    const result =
      custom ??
      (call.path === "/config"
        ? { body: PUBLIC_CONFIG }
        : call.path === "/auth/session"
          ? { body: { user: session } }
          : {
              status: 404,
              body: {
                error: {
                  code: "NOT_FOUND",
                  message: "We couldn't find that.",
                  requestId: "req_TEST",
                },
              },
            });
    const status = result.status ?? 200;
    return status === 204
      ? new Response(null, { status })
      : new Response(JSON.stringify(result.body ?? {}), {
          status,
          headers: { "Content-Type": "application/json" },
        });
  });
  return {
    calls,
    spy,
    find: (method: string, path: string) =>
      calls.filter((c) => c.method === method && c.path.startsWith(path)),
  };
}

/** A Turnstile stand-in that issues a token as soon as it renders. */
export function stubTurnstile(): void {
  window.turnstile = {
    render: (_element, options) => {
      options.callback("turnstile-test-token");
      return "widget-1";
    },
    remove: () => {},
  };
}

/**
 * Role tests for every M2 endpoint (SPEC.md §2.2, §6.3, §8.2, FR-AUTH-10):
 * visitor, pending, member, suspended and admin.
 */

import { describe, expect, it } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import { type Persona, seedUser, sessionFor, T0, testApp, testClock } from "./helpers.ts";

type Role = "visitor" | Persona;
const ROLES: Role[] = ["visitor", "pending", "member", "suspended", "admin"];

interface EndpointCase {
  name: string;
  method: string;
  path: string;
  body?: (role: Role) => unknown;
  /** Expected status, or [status, error code], per role. */
  expect: Record<Role, number | [number, string]>;
}

const UNAUTH: [number, string] = [401, "UNAUTHENTICATED"];
const ONBOARD: [number, string] = [403, "ONBOARDING_REQUIRED"];
const SUSPENDED: [number, string] = [403, "ACCOUNT_SUSPENDED"];
const NOT_PENDING: [number, string] = [403, "FORBIDDEN"];

let seq = 0;
function nextHandle(): string {
  seq += 1;
  return `role_${seq}_${Date.now().toString(36).slice(-5)}`;
}
const HIDDEN: [number, string] = [404, "NOT_FOUND"];
const ADMIN_ONLY = { visitor: HIDDEN, pending: HIDDEN, member: HIDDEN, suspended: HIDDEN } as const;
const CASES: EndpointCase[] = [
  {
    name: "GET /admin/metrics",
    method: "GET",
    path: "/api/v1/admin/metrics",
    expect: { ...ADMIN_ONLY, admin: 200 },
  },
  {
    name: "GET /admin/reports",
    method: "GET",
    path: "/api/v1/admin/reports",
    expect: { ...ADMIN_ONLY, admin: 200 },
  },
  {
    name: "POST /admin/users/:id/unsuspend (unknown member)",
    method: "POST",
    path: `/api/v1/admin/users/${newId("usr", T0)}/unsuspend`,
    expect: { ...ADMIN_ONLY, admin: HIDDEN },
  },
  {
    name: "GET /config",
    method: "GET",
    path: "/api/v1/config",
    expect: { visitor: 200, pending: 200, member: 200, suspended: 200, admin: 200 },
  },
  {
    name: "GET /geo/fsa/:code",
    method: "GET",
    path: "/api/v1/geo/fsa/M5V",
    expect: { visitor: 200, pending: 200, member: 200, suspended: 200, admin: 200 },
  },
  {
    name: "GET /auth/session",
    method: "GET",
    path: "/api/v1/auth/session",
    expect: { visitor: 200, pending: 200, member: 200, suspended: 200, admin: 200 },
  },
  {
    name: "GET /me",
    method: "GET",
    path: "/api/v1/me",
    expect: { visitor: UNAUTH, pending: 200, member: 200, suspended: 200, admin: 200 },
  },
  {
    name: "GET /me/handle-available",
    method: "GET",
    path: "/api/v1/me/handle-available?handle=someone_new",
    expect: { visitor: UNAUTH, pending: 200, member: 200, suspended: 200, admin: 200 },
  },
  {
    name: "POST /me/onboarding",
    method: "POST",
    path: "/api/v1/me/onboarding",
    body: () => ({
      displayName: "Role Tester",
      handle: nextHandle(),
      postalCode: "M5V",
      ageAttested: true,
      acceptTerms: true,
      termsVersion: "2026-12-01",
      privacyVersion: "2026-12-01",
      marketingOptIn: false,
    }),
    expect: {
      visitor: UNAUTH,
      pending: 200,
      member: NOT_PENDING,
      suspended: NOT_PENDING,
      admin: NOT_PENDING,
    },
  },
  {
    name: "POST /me/waitlist",
    method: "POST",
    path: "/api/v1/me/waitlist",
    body: () => ({ postalCode: "H2X", consent: true }),
    expect: {
      visitor: UNAUTH,
      pending: 201,
      member: NOT_PENDING,
      suspended: NOT_PENDING,
      admin: NOT_PENDING,
    },
  },
  {
    name: "PATCH /me",
    method: "PATCH",
    path: "/api/v1/me",
    body: () => ({ bio: "Hello" }),
    expect: { visitor: UNAUTH, pending: ONBOARD, member: 200, suspended: SUSPENDED, admin: 200 },
  },
  {
    name: "POST /me/scan-notice",
    method: "POST",
    path: "/api/v1/me/scan-notice",
    expect: { visitor: UNAUTH, pending: ONBOARD, member: 204, suspended: SUSPENDED, admin: 204 },
  },
  {
    name: "POST /auth/logout-all",
    method: "POST",
    path: "/api/v1/auth/logout-all",
    expect: { visitor: UNAUTH, pending: 204, member: 204, suspended: 204, admin: 204 },
  },
  {
    name: "POST /auth/logout",
    method: "POST",
    path: "/api/v1/auth/logout",
    expect: { visitor: UNAUTH, pending: 204, member: 204, suspended: 204, admin: 204 },
  },
];

const clock = testClock();
const call = testApp(clock);

async function cookieFor(role: Role): Promise<string | undefined> {
  if (role === "visitor") return undefined;
  return sessionFor(await seedUser(role));
}

describe("§2.2 role matrix for M2 endpoints", () => {
  for (const endpoint of CASES) {
    for (const role of ROLES) {
      const expected = endpoint.expect[role];
      const [status, code] = Array.isArray(expected) ? expected : [expected, undefined];
      it(`§2.2 ${endpoint.name} as ${role} → ${status}${code ? ` ${code}` : ""}`, async () => {
        const cookie = await cookieFor(role);
        const res = await call(endpoint.path, {
          method: endpoint.method,
          ...(cookie ? { cookie } : {}),
          ...(endpoint.body ? { body: endpoint.body(role) } : {}),
        });
        expect(res.status).toBe(status);
        if (code) {
          expect(((await res.json()) as { error: { code: string } }).error.code).toBe(code);
        }
      });
    }
  }

  it("FR-AUTH-10 /auth/session reports the signed-in status for each role", async () => {
    for (const role of ["pending", "member", "suspended", "admin"] as const) {
      const res = await call("/api/v1/auth/session", { cookie: (await cookieFor(role)) ?? "" });
      const body = (await res.json()) as { user: { status: string; role: string } };
      expect(body.user.status).toBe(
        role === "pending" ? "pending_onboarding" : role === "suspended" ? "suspended" : "active",
      );
      expect(body.user.role).toBe(role === "admin" ? "admin" : "member");
    }
  });
});

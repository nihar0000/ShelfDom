/**
 * Onboarding and profile edits (SPEC.md §2.3.2, §2.6, §4.7.2, §4.7.4,
 * FR-ONB-01 to 06, FR-PROF-06).
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/shared/dates.ts";
import { newId } from "../../src/shared/ids.ts";
import {
  copies,
  handleReservations,
  userActivityDays,
  users,
  waitlistEntries,
  works,
} from "../../src/worker/db/schema.ts";
import { db, seedUser, sessionFor, T0, type TestClock, testApp, testClock } from "./helpers.ts";

let clock: TestClock;
let call: ReturnType<typeof testApp>;

beforeEach(() => {
  clock = testClock();
  call = testApp(clock);
});

let handleSeq = 0;
function freshHandle(base = "reader"): string {
  handleSeq += 1;
  return `${base}_${handleSeq}${Date.now().toString(36).slice(-5)}`;
}

function onboardingBody(overrides: Record<string, unknown> = {}) {
  return {
    displayName: "Ada Lovelace",
    handle: freshHandle("ada"),
    postalCode: "m5v 2t6",
    ageAttested: true,
    acceptTerms: true,
    termsVersion: "2026-12-01",
    privacyVersion: "2026-12-01",
    marketingOptIn: false,
    ...overrides,
  };
}

async function pendingCookie() {
  const user = await seedUser("pending");
  return { user, cookie: await sessionFor(user) };
}

const onboard = (cookie: string, body: unknown) =>
  call("/api/v1/me/onboarding", { method: "POST", cookie, body });

async function errorOf(res: Response) {
  return ((await res.json()) as { error: { code: string; details?: unknown } }).error;
}

describe("POST /me/onboarding", () => {
  it("FR-ONB-01 FR-ONB-02 activates the account and stores only the FSA", async () => {
    const { user, cookie } = await pendingCookie();
    const body = onboardingBody({ displayName: "  Ada​ Lovelace ", marketingOptIn: true });
    const res = await onboard(cookie, body);
    expect(res.status).toBe(200);
    const me = (await res.json()) as Record<string, unknown>;
    expect(me).toMatchObject({
      status: "active",
      displayName: "Ada Lovelace",
      handle: body.handle,
      fsa: "M5V",
      areaLabel: "Downtown Toronto (CN Tower) area",
      marketingOptIn: true,
    });
    const row = await db.select().from(users).where(eq(users.id, user.id)).get();
    expect(row).toMatchObject({
      fsa: "M5V",
      status: "active",
      ageAttestedAt: T0,
      termsVersion: "2026-12-01",
      privacyVersion: "2026-12-01",
      termsAcceptedAt: T0,
      marketingOptInAt: T0,
    });
    // The full postal code is never stored anywhere on the row.
    expect(JSON.stringify(row)).not.toMatch(/2T6/i);
  });

  it("§2.6 rejects an invalid postal code format, and an unknown FSA with POSTAL_CODE_INVALID", async () => {
    const { cookie } = await pendingCookie();
    const bad = await onboard(cookie, onboardingBody({ postalCode: "12345" }));
    expect(bad.status).toBe(400);
    expect((await errorOf(bad)).details).toEqual([
      { path: "postalCode", message: "Enter a valid Canadian postal code, like M1B 2K3." },
    ]);
    const unknown = await onboard(cookie, onboardingBody({ postalCode: "M0A 1A1" }));
    expect(unknown.status).toBe(400);
    expect((await errorOf(unknown)).code).toBe("POSTAL_CODE_INVALID");
  });

  it("FR-ONB-04 a Quebec FSA returns 403 REGION_NOT_AVAILABLE; the waitlist keeps the account pending", async () => {
    const { user, cookie } = await pendingCookie();
    const res = await onboard(cookie, onboardingBody({ postalCode: "H2X 1Y4" }));
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe("REGION_NOT_AVAILABLE");

    const joined = await call("/api/v1/me/waitlist", {
      method: "POST",
      cookie,
      body: { postalCode: "H2X 1Y4", consent: true },
    });
    expect(joined.status).toBe(201);
    expect(await joined.json()).toEqual({ joined: true });
    const entry = await db
      .select()
      .from(waitlistEntries)
      .where(eq(waitlistEntries.email, user.email))
      .get();
    expect(entry?.fsa).toBe("H2X");
    const row = await db.select().from(users).where(eq(users.id, user.id)).get();
    expect(row?.status).toBe("pending_onboarding");
  });

  it("FR-ONB-04 a Quebec FSA is accepted when QUEBEC_SIGNUPS_ENABLED is true", async () => {
    const quebecCall = testApp(clock, { QUEBEC_SIGNUPS_ENABLED: "true" });
    const { cookie } = await pendingCookie();
    const res = await quebecCall("/api/v1/me/onboarding", {
      method: "POST",
      cookie,
      body: onboardingBody({ postalCode: "H2X" }),
    });
    expect(res.status).toBe(200);
  });

  it("FR-ONB-06 a taken handle returns 409 HANDLE_TAKEN with three available suggestions", async () => {
    const taken = await seedUser("member", { handle: freshHandle("bookworm") });
    const { cookie } = await pendingCookie();
    const res = await onboard(cookie, onboardingBody({ handle: taken.handle }));
    expect(res.status).toBe(409);
    const error = await errorOf(res);
    expect(error.code).toBe("HANDLE_TAKEN");
    const suggestions = (error.details as { suggestions: string[] }).suggestions;
    expect(suggestions).toHaveLength(3);
    for (const handle of suggestions) {
      expect(handle).toMatch(/^[a-z0-9_]{3,20}$/);
      expect(handle).not.toBe(taken.handle);
    }
  });

  it("§13.6 a reserved handle returns 409 HANDLE_TAKEN", async () => {
    const { cookie } = await pendingCookie();
    const res = await onboard(cookie, onboardingBody({ handle: "Admin" }));
    expect(res.status).toBe(409);
  });

  it("§2.6 validates display name and handle format; unknown keys are rejected", async () => {
    const { cookie } = await pendingCookie();
    for (const displayName of ["A", "Visit www.spam.com", "x".repeat(41), "Bad<script>"]) {
      expect((await onboard(cookie, onboardingBody({ displayName }))).status).toBe(400);
    }
    for (const handle of ["ab", "has space", "UPPER-dash", "a".repeat(21)]) {
      expect((await onboard(cookie, onboardingBody({ handle }))).status).toBe(400);
    }
    expect((await onboard(cookie, onboardingBody({ role: "admin" }))).status).toBe(400);
    expect((await onboard(cookie, onboardingBody({ ageAttested: false }))).status).toBe(400);
  });

  it("FR-ONB-01 stale legal versions return 409 TERMS_VERSION_STALE", async () => {
    const { cookie } = await pendingCookie();
    const res = await onboard(cookie, onboardingBody({ termsVersion: "2025-01-01" }));
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe("TERMS_VERSION_STALE");
  });

  it("FR-ONB-01 an onboarded member cannot onboard again", async () => {
    const member = await seedUser("member");
    const res = await onboard(await sessionFor(member), onboardingBody());
    expect(res.status).toBe(403);
  });
});

describe("GET /me/handle-available", () => {
  it("FR-ONB-06 reports availability and suggests alternatives", async () => {
    const taken = await seedUser("member", { handle: freshHandle("quill") });
    const { cookie } = await pendingCookie();
    const free = await call(`/api/v1/me/handle-available?handle=${freshHandle("unique")}`, {
      cookie,
    });
    const freeBody = (await free.json()) as { available: boolean; suggestions: string[] };
    expect(freeBody.available).toBe(true);
    expect(freeBody.suggestions).toHaveLength(3);
    const busy = await call(`/api/v1/me/handle-available?handle=${taken.handle}`, { cookie });
    const body = (await busy.json()) as { available: boolean; suggestions: string[] };
    expect(body.available).toBe(false);
    expect(body.suggestions.length).toBeGreaterThan(0);
    const reserved = await call("/api/v1/me/handle-available?handle=support", { cookie });
    expect(((await reserved.json()) as { available: boolean }).available).toBe(false);
  });
});

describe("PATCH /me", () => {
  it("FR-PROF-06 a handle can change once per 30 days; the old handle is reserved for 30 days", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member);
    const next = freshHandle("renamed");
    const res = await call("/api/v1/me", { method: "PATCH", cookie, body: { handle: next } });
    expect(res.status).toBe(200);
    const me = (await res.json()) as { handle: string; handleChangeAvailableAt: string };
    expect(me.handle).toBe(next);
    expect(me.handleChangeAvailableAt).toBe(new Date(T0 + 30 * DAY_MS).toISOString());

    const reservation = await db
      .select()
      .from(handleReservations)
      .where(eq(handleReservations.handle, member.handle ?? ""))
      .get();
    expect(reservation?.expiresAt).toBe(T0 + 30 * DAY_MS);

    // Another member can't take the released handle while it's reserved.
    const other = await seedUser("member");
    const grab = await call("/api/v1/me", {
      method: "PATCH",
      cookie: await sessionFor(other),
      body: { handle: member.handle },
    });
    expect(grab.status).toBe(409);
    expect((await errorOf(grab)).code).toBe("HANDLE_TAKEN");

    clock.advance(29 * DAY_MS);
    const again = await call("/api/v1/me", {
      method: "PATCH",
      cookie,
      body: { handle: freshHandle("third") },
    });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe("HANDLE_COOLDOWN");

    clock.advance(DAY_MS);
    const allowed = await call("/api/v1/me", {
      method: "PATCH",
      cookie,
      body: { handle: freshHandle("third") },
    });
    expect(allowed.status).toBe(200);
  });

  it("§4.7.4 a postal-code change updates users.fsa and every owned copy's owner_fsa", async () => {
    const member = await seedUser("member");
    const workId = newId("wrk", T0);
    await db.insert(works).values({
      id: workId,
      title: "Test Work",
      normTitle: "test work",
      normKey: `test work|${workId}`,
      slug: `test-work-${workId.toLowerCase()}`,
      source: "openlibrary",
      fetchedAt: T0,
      createdAt: T0,
      updatedAt: T0,
    });
    for (let i = 0; i < 2; i += 1) {
      await db.insert(copies).values({
        id: newId("cpy", T0 + i),
        ownerId: member.id,
        workId,
        ownerFsa: "M5V",
        addedVia: "search",
        createdAt: T0,
        updatedAt: T0,
      });
    }
    const res = await call("/api/v1/me", {
      method: "PATCH",
      cookie: await sessionFor(member),
      body: { postalCode: "K1A 0B1" },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { fsa: string }).fsa).toBe("K1A");
    const owned = await db.select().from(copies).where(eq(copies.ownerId, member.id)).all();
    expect(owned.map((copy) => copy.ownerFsa)).toEqual(["K1A", "K1A"]);
  });

  it("§4.7.4 a Quebec postal code is refused for members while signups are closed", async () => {
    const member = await seedUser("member");
    const res = await call("/api/v1/me", {
      method: "PATCH",
      cookie: await sessionFor(member),
      body: { postalCode: "H2X" },
    });
    expect(res.status).toBe(403);
  });

  it("§2.6 updates profile fields; empty patches and bad values are rejected", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member);
    const res = await call("/api/v1/me", {
      method: "PATCH",
      cookie,
      body: {
        bio: "Line one\nLine two",
        defaultRadiusKm: 50,
        profileVisibility: "public",
        crestSeed: 42,
      },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      bio: "Line one\nLine two",
      defaultRadiusKm: 50,
      profileVisibility: "public",
      avatar: { kind: "crest", crestSeed: 42, photoUrl: null },
    });
    expect((await call("/api/v1/me", { method: "PATCH", cookie, body: {} })).status).toBe(400);
    expect(
      (await call("/api/v1/me", { method: "PATCH", cookie, body: { defaultRadiusKm: 7 } })).status,
    ).toBe(400);
    expect(
      (await call("/api/v1/me", { method: "PATCH", cookie, body: { bio: "x".repeat(281) } }))
        .status,
    ).toBe(400);
  });

  it("FR-PROF-05 the Google photo shows only when opted in", async () => {
    const member = await seedUser("member", {
      googlePhotoUrl: "https://lh3.googleusercontent.com/a/p",
    });
    const cookie = await sessionFor(member);
    const before = (await (await call("/api/v1/me", { cookie })).json()) as {
      avatar: { kind: string };
    };
    expect(before.avatar.kind).toBe("crest");
    const after = await call("/api/v1/me", {
      method: "PATCH",
      cookie,
      body: { useGooglePhoto: true },
    });
    expect(await after.json()).toMatchObject({
      avatar: { kind: "photo", photoUrl: "https://lh3.googleusercontent.com/a/p" },
    });
  });
});

describe("POST /me/scan-notice and activity", () => {
  it("§4.7.4 acknowledges the scan notice", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member);
    expect((await call("/api/v1/me/scan-notice", { method: "POST", cookie })).status).toBe(204);
    const me = (await (await call("/api/v1/me", { cookie })).json()) as {
      scanNoticeAcknowledged: boolean;
    };
    expect(me.scanNoticeAcknowledged).toBe(true);
  });

  it("§7.6 records one activity day per member per UTC day", async () => {
    const member = await seedUser("member");
    const cookie = await sessionFor(member);
    await call("/api/v1/me", { cookie });
    await call("/api/v1/me", { cookie });
    clock.advance(DAY_MS);
    await call("/api/v1/me", { cookie });
    const days = await db
      .select()
      .from(userActivityDays)
      .where(eq(userActivityDays.userId, member.id))
      .all();
    expect(days).toHaveLength(2);
    const row = await db.select().from(users).where(eq(users.id, member.id)).get();
    expect(row?.lastActiveAt).toBe(clock.now);
  });
});

describe("GET /geo/fsa/:code", () => {
  it("§4.7.2 returns the area label for an FSA or a full postal code", async () => {
    const res = await call("/api/v1/geo/fsa/M1B%202K3");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      fsa: "M1B",
      areaLabel: "Scarborough (Malvern) area",
      province: "ON",
      quebec: false,
    });
    expect(((await (await call("/api/v1/geo/fsa/h2x")).json()) as { quebec: boolean }).quebec).toBe(
      true,
    );
  });

  it("§4.7.2 invalid format → 400 POSTAL_CODE_INVALID; unknown FSA → 404 FSA_NOT_FOUND", async () => {
    expect((await call("/api/v1/geo/fsa/12345")).status).toBe(400);
    const unknown = await call("/api/v1/geo/fsa/M0A");
    expect(unknown.status).toBe(404);
    expect((await errorOf(unknown)).code).toBe("FSA_NOT_FOUND");
  });
});

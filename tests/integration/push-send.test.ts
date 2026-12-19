/**
 * `push.send` (SPEC.md §4.8, FR-NOTIF-02/03; M4 acceptance criterion 5):
 * empty VAPID-signed pushes, 404/410 removes a subscription, repeated
 * failures remove it after `PUSH_MAX_FAILURES`, and per-type opt-outs hold.
 */
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import { notifications, pushSubscriptions, users } from "../../src/worker/db/schema.ts";
import type { Bindings } from "../../src/worker/env.ts";
import { loadConfig } from "../../src/worker/env.ts";
import { encodeBase64Url } from "../../src/worker/lib/crypto.ts";
import { SubrequestBudget } from "../../src/worker/lib/upstream.ts";
import { PUSH_MAX_FAILURES, runPushSend } from "../../src/worker/services/push/subscriptions.ts";
import { db, seedUser, T0 } from "./helpers.ts";

afterEach(() => vi.unstubAllGlobals());

async function pushConfig() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  return {
    ...loadConfig(env as unknown as Bindings),
    VAPID_PUBLIC_KEY: encodeBase64Url(raw),
    VAPID_PRIVATE_KEY_JWK: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
  };
}

async function seedSubscription(userId: string, name: string, failureCount = 0) {
  const endpoint = `https://web.push.apple.com/${name}-${crypto.randomUUID()}`;
  await db.insert(pushSubscriptions).values({
    id: newId("psh", T0),
    userId,
    endpoint,
    p256dh: "BPk",
    auth: "au",
    failureCount,
    createdAt: T0,
  });
  return endpoint;
}

async function seedNotification(userId: string) {
  const id = newId("ntf", T0);
  await db.insert(notifications).values({ id, userId, type: "offer_received", createdAt: T0 });
  return id;
}

describe("§4.8 push.send", () => {
  it("§4.8 FR-NOTIF-02 sends empty signed pushes and removes dead subscriptions", async () => {
    const config = await pushConfig();
    const member = await seedUser("member");
    const ok = await seedSubscription(member.id, "ok");
    const gone = await seedSubscription(member.id, "gone");
    const missing = await seedSubscription(member.id, "missing");
    const flaky = await seedSubscription(member.id, "flaky");
    const worn = await seedSubscription(member.id, "worn", PUSH_MAX_FAILURES - 1);
    const statusFor: Record<string, number> = {
      [ok]: 201,
      [gone]: 410,
      [missing]: 404,
      [flaky]: 500,
      [worn]: 503,
    };
    const fetchMock = vi.fn(
      async (url: string, _init: RequestInit) =>
        new Response(null, { status: statusFor[url] ?? 500 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await runPushSend(
      db,
      config,
      { userId: member.id, notificationId: await seedNotification(member.id) },
      T0,
      new SubrequestBudget(50),
    );

    expect(result).toEqual({ sent: 1, removed: 3 });
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.body).toBeUndefined();
      expect(String((init.headers as Record<string, string>).Authorization)).toMatch(
        /^vapid t=.+, k=.+$/,
      );
    }
    const left = await db
      .select({
        endpoint: pushSubscriptions.endpoint,
        failureCount: pushSubscriptions.failureCount,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, member.id));
    expect(left.map((row) => row.endpoint).sort()).toEqual([flaky, ok].sort());
    expect(left.find((row) => row.endpoint === flaky)?.failureCount).toBe(1);
  });

  it("FR-NOTIF-03 respects a per-type opt-out and sends nothing", async () => {
    const config = await pushConfig();
    const member = await seedUser("member");
    await db
      .update(users)
      .set({
        notifyPrefs: {
          push: { offers: false, messages: true, wanted: true, loans: true, trades: true },
          digest: false,
        },
      })
      .where(eq(users.id, member.id));
    await seedSubscription(member.id, "muted");
    const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await runPushSend(
      db,
      config,
      { userId: member.id, notificationId: await seedNotification(member.id) },
      T0,
      new SubrequestBudget(50),
    );
    expect(result).toEqual({ sent: 0, removed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

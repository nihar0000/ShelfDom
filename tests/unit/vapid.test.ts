/**
 * VAPID authorisation (SPEC.md §4.9 "Web Push", RFC 8292): an ES256 JWT for
 * the endpoint's origin, valid 12 hours, that verifies with the public key.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateVapidKeys } from "../../scripts/generate-vapid-keys.ts";
import { decodeBase64Url, encodeBase64Url } from "../../src/worker/lib/crypto.ts";
import {
  sendEmptyPush,
  VAPID_TTL_SECONDS,
  vapidAuthorization,
} from "../../src/worker/services/push/vapid.ts";

const NOW = Date.UTC(2026, 11, 7, 15, 0, 0);

async function keyPair() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    verifyKey: pair.publicKey,
    keys: {
      publicKey: encodeBase64Url(raw),
      privateKeyJwk: JSON.stringify(jwk),
      subject: "mailto:push@example.com",
    },
  };
}

const decodeJson = (part: string) => JSON.parse(new TextDecoder().decode(decodeBase64Url(part)));

afterEach(() => vi.unstubAllGlobals());

describe("§4.9 VAPID", () => {
  it("§4.9 FR-NOTIF-02 signs an ES256 JWT for the endpoint origin that verifies", async () => {
    const { keys, verifyKey } = await keyPair();
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc123",
      keys,
      NOW,
    );
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match?.[2]).toBe(keys.publicKey);
    const [h, c, s] = (match?.[1] ?? "").split(".");
    expect(decodeJson(h ?? "")).toEqual({ typ: "JWT", alg: "ES256" });
    expect(decodeJson(c ?? "")).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: NOW / 1000 + VAPID_TTL_SECONDS,
      sub: "mailto:push@example.com",
    });
    const signature = decodeBase64Url(s ?? "");
    expect(signature).toHaveLength(64);
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      signature,
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(valid).toBe(true);
  });

  it("§4.9 sends an empty push and reports the status, or 0 on network failure", async () => {
    const { keys } = await keyPair();
    const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendEmptyPush("https://web.push.apple.com/x", keys, NOW)).toBe(201);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    expect(init.headers).toMatchObject({ TTL: "86400", Urgency: "normal", "Content-Length": "0" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    );
    expect(await sendEmptyPush("https://web.push.apple.com/x", keys, NOW)).toBe(0);
  });
});

describe("scripts/generate-vapid-keys.ts", () => {
  it("§4.9 generates a P-256 pair whose JWT verifies with the published public key", async () => {
    const { publicKey, privateJwk } = await generateVapidKeys();
    expect(decodeBase64Url(publicKey)).toHaveLength(65);
    expect(Object.keys(JSON.parse(privateJwk)).sort()).toEqual(["crv", "d", "kty", "x", "y"]);
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      { publicKey, privateKeyJwk: privateJwk, subject: "mailto:push@example.com" },
      NOW,
    );
    const [, token = ""] = /t=([^,]+)/.exec(header) ?? [];
    const [head = "", payload = "", signature = ""] = token.split(".");
    const verifyKey = await crypto.subtle.importKey(
      "raw",
      decodeBase64Url(publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      decodeBase64Url(signature),
      new TextEncoder().encode(`${head}.${payload}`),
    );
    expect(valid).toBe(true);
  });
});

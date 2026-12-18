/**
 * VAPID-signed, empty Web Push requests (SPEC.md §4.9 "Web Push", FR-NOTIF-02).
 * No payload is sent: the service worker fetches the newest notification.
 * The JWT is ES256 with `{ aud: <endpoint origin>, exp: now + 12 h, sub }`.
 * WebCrypto ECDSA signatures are already in the raw r‖s form JWS expects.
 */
import { encodeBase64Url } from "../../lib/crypto.ts";

export const VAPID_TTL_SECONDS = 12 * 60 * 60;
const PUSH_TTL_SECONDS = 86_400;
const PUSH_TIMEOUT_MS = 10_000;

export interface VapidKeys {
  publicKey: string;
  /** The private key as a JWK JSON string (`VAPID_PRIVATE_KEY_JWK`). */
  privateKeyJwk: string;
  subject: string;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function importPrivateKey(jwkJson: string): Promise<CryptoKey> {
  let key = keyCache.get(jwkJson);
  if (!key) {
    const jwk = JSON.parse(jwkJson) as JsonWebKey;
    key = crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
      "sign",
    ]);
    keyCache.set(jwkJson, key);
  }
  return key;
}

const encodeJson = (value: unknown) =>
  encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));

/** `vapid t=<JWT>, k=<public key>` for one push endpoint. */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  now: number,
): Promise<string> {
  const header = encodeJson({ typ: "JWT", alg: "ES256" });
  const claims = encodeJson({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + VAPID_TTL_SECONDS,
    sub: keys.subject,
  });
  const signingInput = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    await importPrivateKey(keys.privateKeyJwk),
    new TextEncoder().encode(signingInput),
  );
  return `vapid t=${signingInput}.${encodeBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/** Send one empty push. Returns the HTTP status, or 0 on a network failure or timeout. */
export async function sendEmptyPush(
  endpoint: string,
  keys: VapidKeys,
  now: number,
): Promise<number> {
  const authorization = await vapidAuthorization(endpoint, keys, now);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: authorization,
        TTL: String(PUSH_TTL_SECONDS),
        Urgency: "normal",
        "Content-Length": "0",
      },
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    await res.body?.cancel();
    return res.status;
  } catch {
    return 0;
  }
}

/**
 * Signed one-click unsubscribe tokens (SPEC.md §4.7.17, §6.11.5): HMAC-SHA256
 * with `UNSUBSCRIBE_SIGNING_KEY` over `{ userId, purpose: "digest" }`. No expiry,
 * so links in old emails keep working; they can only turn the digest off.
 */
import { z } from "zod";
import { idPattern } from "../../../shared/ids.ts";
import { decodeBase64Url, encodeBase64Url, timingSafeEqual } from "../../lib/crypto.ts";

const payloadSchema = z.object({
  userId: z.string().regex(idPattern("usr")),
  purpose: z.literal("digest"),
});

async function sign(key: string, payload: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(payload));
  return encodeBase64Url(new Uint8Array(mac));
}

export async function unsubscribeToken(key: string, userId: string): Promise<string> {
  const payload = encodeBase64Url(
    new TextEncoder().encode(JSON.stringify({ userId, purpose: "digest" })),
  );
  return `${payload}.${await sign(key, payload)}`;
}

/** The token's user ID, or null when it's malformed or the signature doesn't match. */
export async function verifyUnsubscribeToken(key: string, token: string): Promise<string | null> {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  if (!timingSafeEqual(signature, await sign(key, payload))) return null;
  try {
    const parsed = payloadSchema.safeParse(
      JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))),
    );
    return parsed.success ? parsed.data.userId : null;
  } catch {
    return null;
  }
}

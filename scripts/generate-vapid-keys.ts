/**
 * Generate a VAPID key pair for Web Push (SPEC.md §4.9, FR-NOTIF-02, §6.8).
 *
 *   pnpm tsx scripts/generate-vapid-keys.ts                 # local: prints both keys for .dev.vars
 *   pnpm tsx scripts/generate-vapid-keys.ts --put staging   # stores the private key as a staging secret
 *   pnpm tsx scripts/generate-vapid-keys.ts --put production
 *
 * With `--put`, the private JWK goes straight to `wrangler secret put
 * VAPID_PRIVATE_KEY_JWK` on stdin and is never printed. Put the printed public
 * key in that environment's `VAPID_PUBLIC_KEY` var in wrangler.jsonc. Rotating
 * keys invalidates existing push subscriptions (members re-enable push).
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export interface VapidKeys {
  publicKey: string;
  privateJwk: string;
}

function base64Url(bytes: ArrayBuffer): string {
  return Buffer.from(bytes).toString("base64url");
}

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  // Browsers take the uncompressed P-256 point (65 bytes) as applicationServerKey.
  const publicKey = base64Url(
    (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
  );
  const { kty, crv, x, y, d } = (await crypto.subtle.exportKey(
    "jwk",
    pair.privateKey,
  )) as JsonWebKey;
  return { publicKey, privateJwk: JSON.stringify({ kty, crv, x, y, d }) };
}

function putSecret(env: string, value: string): void {
  const args = ["exec", "wrangler", "secret", "put", "VAPID_PRIVATE_KEY_JWK"];
  if (env !== "production") args.push("--env", env);
  const result = spawnSync("pnpm", args, {
    input: value,
    stdio: ["pipe", "inherit", "inherit"],
    shell: process.platform === "win32",
  });
  if (result.status !== 0) throw new Error(`wrangler secret put failed (exit ${result.status})`);
}

async function main(): Promise<void> {
  const flag = process.argv.indexOf("--put");
  const env = flag >= 0 ? process.argv[flag + 1] : undefined;
  if (flag >= 0 && !env) throw new Error("--put needs an environment: staging or production");
  const keys = await generateVapidKeys();
  console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
  if (env) {
    putSecret(env, keys.privateJwk);
    console.log(
      `Stored VAPID_PRIVATE_KEY_JWK for ${env}. Set VAPID_PUBLIC_KEY above in wrangler.jsonc.`,
    );
  } else {
    console.log(`VAPID_PRIVATE_KEY_JWK=${keys.privateJwk}`);
  }
}

// Run only when executed directly, not when a test imports generateVapidKeys.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

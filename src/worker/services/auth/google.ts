/**
 * Google sign-in (SPEC.md §3.5, §4.9, §6.2, FR-AUTH-01, FR-AUTH-02): OpenID
 * Connect authorization code flow with PKCE (S256) and `state`, scopes
 * `openid email profile`. A small in-house client (spec v1.0.3) on Web Crypto.
 *
 * The ID token comes straight from Google's token endpoint over TLS, so it is
 * decoded without a separate signature check (OpenID Connect Core 1.0 §3.1.3.7);
 * `aud`, `iss`, `exp` and `email_verified` are still checked.
 */
import { z } from "zod";
import { decodeBase64Url, encodeBase64Url, randomBytes } from "../../lib/crypto.ts";

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const TIMEOUT_MS = 8_000;

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Contents of the short-lived OAuth cookie (§6.2). */
export const oauthStateSchema = z
  .object({
    state: z.string().min(43).max(64),
    codeVerifier: z.string().min(43).max(128),
    next: z.string().nullable(),
  })
  .strict();
export type OAuthState = z.infer<typeof oauthStateSchema>;

export function encodeOAuthState(value: OAuthState): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

export function decodeOAuthState(cookie: string): OAuthState | null {
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(cookie)));
    const parsed = oauthStateSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A fresh `state` and PKCE verifier (32 random bytes each, base64url). */
export function newOAuthSecrets(): { state: string; codeVerifier: string } {
  return {
    state: encodeBase64Url(randomBytes(32)),
    codeVerifier: encodeBase64Url(randomBytes(32)),
  };
}

export async function codeChallenge(codeVerifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return encodeBase64Url(new Uint8Array(digest));
}

export async function authorizationUrl(
  client: GoogleClient,
  state: string,
  codeVerifier: string,
): Promise<string> {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: await codeChallenge(codeVerifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

const tokenResponseSchema = z.object({ id_token: z.string().min(1) });

const idTokenClaimsSchema = z.object({
  iss: z.string(),
  aud: z.string(),
  sub: z.string().min(1).max(255),
  exp: z.number(),
  email: z.email(),
  email_verified: z.boolean(),
  picture: z.url({ protocol: /^https$/ }).optional(),
});

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  picture: string | null;
}

export class GoogleAuthError extends Error {
  constructor(reason: string) {
    super(`Google sign-in failed: ${reason}`);
    this.name = "GoogleAuthError";
  }
}

/** Decode and check the ID token claims. Throws `GoogleAuthError`. */
export function parseIdToken(idToken: string, clientId: string, now: number): GoogleIdentity {
  const payload = idToken.split(".")[1];
  if (!payload) throw new GoogleAuthError("malformed id_token");
  let claims: z.infer<typeof idTokenClaimsSchema>;
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
    claims = idTokenClaimsSchema.parse(json);
  } catch {
    throw new GoogleAuthError("invalid id_token claims");
  }
  if (claims.aud !== clientId) throw new GoogleAuthError("audience mismatch");
  if (!GOOGLE_ISSUERS.has(claims.iss)) throw new GoogleAuthError("issuer mismatch");
  if (claims.exp * 1000 <= now) throw new GoogleAuthError("id_token expired");
  return {
    sub: claims.sub,
    email: claims.email.toLowerCase(),
    emailVerified: claims.email_verified,
    picture: claims.picture ?? null,
  };
}

/** Exchange the authorization code (with the PKCE verifier) for the user's identity. */
export async function exchangeCode(
  client: GoogleClient,
  code: string,
  codeVerifier: string,
  now: number,
): Promise<GoogleIdentity> {
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: client.redirectUri,
        client_id: client.clientId,
        client_secret: client.clientSecret,
        code_verifier: codeVerifier,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GoogleAuthError("token endpoint unreachable");
  }
  if (!res.ok) throw new GoogleAuthError(`token endpoint returned ${res.status}`);
  const parsed = tokenResponseSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new GoogleAuthError("no id_token in token response");
  return parseIdToken(parsed.data.id_token, client.clientId, now);
}

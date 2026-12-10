/**
 * Authentication routes (SPEC.md §4.7.3, §6.2, FR-AUTH-01 to 10).
 */
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { magicLinkRequestSchema, magicLinkVerifySchema } from "../../shared/schemas/auth.ts";
import { isSafeNextPath } from "../../shared/schemas/common.ts";
import type { AppContext, AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { timingSafeEqual } from "../lib/crypto.ts";
import { validate } from "../lib/validate.ts";
import { rateLimit } from "../middleware/rate-limit.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { postSignInPath, signInWithGoogle } from "../services/auth/accounts.ts";
import {
  authorizationUrl,
  decodeOAuthState,
  encodeOAuthState,
  exchangeCode,
  GoogleAuthError,
  type GoogleClient,
  newOAuthSecrets,
} from "../services/auth/google.ts";
import { requestMagicLink, verifyMagicLink } from "../services/auth/magic-link.ts";
import {
  clearSessionCookie,
  cookieIsSecure,
  createSession,
  deleteAllSessions,
  deleteSession,
  oauthCookieName,
  setSessionCookie,
} from "../services/auth/sessions.ts";
import { verifyTurnstile } from "../services/auth/turnstile.ts";
import { createResendSender } from "../services/email/sender.ts";
import { toMe } from "../services/profile.ts";

const OAUTH_COOKIE_MAX_AGE = 600;

function googleClient(c: AppContext): GoogleClient | null {
  const config = c.get("config");
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) return null;
  return {
    clientId: config.GOOGLE_CLIENT_ID,
    clientSecret: config.GOOGLE_CLIENT_SECRET,
    redirectUri: `${config.APP_ORIGIN}/api/v1/auth/google/callback`,
  };
}

function authErrorRedirect(c: AppContext, reason: "oauth_failed" | "email_unverified"): Response {
  return c.redirect(`/auth/error?reason=${reason}`, 302);
}

async function startSession(c: AppContext, userId: string): Promise<void> {
  const token = await createSession(
    c.get("db"),
    userId,
    c.req.header("User-Agent") ?? null,
    c.get("clock")(),
  );
  setSessionCookie(c, token);
}

export const authRoutes = new Hono<AppEnv>()
  .post(
    "/auth/magic-link",
    rateLimit("RL_AUTH", "ip"),
    validate("json", magicLinkRequestSchema),
    async (c) => {
      const config = c.get("config");
      const body = c.req.valid("json");
      const human =
        config.TURNSTILE_SECRET_KEY !== null &&
        (await verifyTurnstile({
          secret: config.TURNSTILE_SECRET_KEY,
          token: body.turnstileToken,
          remoteIp: c.req.header("CF-Connecting-IP") ?? null,
          production: config.APP_ENV === "production",
        }));
      if (!human) throw new AppError("TURNSTILE_FAILED");
      await requestMagicLink({
        db: c.get("db"),
        config,
        sender: config.RESEND_API_KEY
          ? createResendSender({
              baseUrl: config.RESEND_BASE_URL,
              apiKey: config.RESEND_API_KEY,
              from: config.EMAIL_FROM,
            })
          : null,
        logger: c.get("logger"),
        email: body.email,
        next: body.next ?? null,
        now: c.get("clock")(),
      });
      return c.json({ sent: true as const }, 202);
    },
  )
  .post(
    "/auth/magic-link/verify",
    rateLimit("RL_AUTH", "ip"),
    validate("json", magicLinkVerifySchema),
    async (c) => {
      const now = c.get("clock")();
      const user = await verifyMagicLink(
        c.get("db"),
        c.get("config"),
        c.req.valid("json").token,
        now,
      );
      await startSession(c, user.id);
      return c.json({
        user: await toMe(c.get("db"), c.get("config"), user, now),
        next: postSignInPath(user, null),
      });
    },
  )
  .get("/auth/google/start", async (c) => {
    const config = c.get("config");
    const client = googleClient(c);
    if (!client) return authErrorRedirect(c, "oauth_failed");
    const requested = c.req.query("next");
    const next = requested && isSafeNextPath(requested) ? requested : null;
    const { state, codeVerifier } = newOAuthSecrets();
    setCookie(c, oauthCookieName(config), encodeOAuthState({ state, codeVerifier, next }), {
      path: "/",
      secure: cookieIsSecure(config),
      httpOnly: true,
      sameSite: "Lax",
      maxAge: OAUTH_COOKIE_MAX_AGE,
    });
    return c.redirect(await authorizationUrl(client, state, codeVerifier), 302);
  })
  .get("/auth/google/callback", async (c) => {
    const config = c.get("config");
    const cookieName = oauthCookieName(config);
    const cookie = getCookie(c, cookieName);
    deleteCookie(c, cookieName, {
      path: "/",
      secure: cookieIsSecure(config),
      httpOnly: true,
      sameSite: "Lax",
    });
    const client = googleClient(c);
    const saved = cookie ? decodeOAuthState(cookie) : null;
    const code = c.req.query("code");
    const state = c.req.query("state");
    if (!client || !saved || !code || !state || !timingSafeEqual(state, saved.state)) {
      return authErrorRedirect(c, "oauth_failed");
    }
    const now = c.get("clock")();
    try {
      const identity = await exchangeCode(client, code, saved.codeVerifier, now);
      if (!identity.emailVerified) return authErrorRedirect(c, "email_unverified");
      const user = await signInWithGoogle(c.get("db"), config, identity, now);
      await startSession(c, user.id);
      return c.redirect(postSignInPath(user, saved.next), 302);
    } catch (error) {
      if (!(error instanceof GoogleAuthError)) throw error;
      c.get("logger").warn("google_sign_in_failed", { reason: error.message });
      return authErrorRedirect(c, "oauth_failed");
    }
  })
  .get("/auth/session", async (c) => {
    const auth = c.get("auth");
    return c.json({
      user: auth ? await toMe(c.get("db"), c.get("config"), auth.user, c.get("clock")()) : null,
    });
  })
  .post("/auth/logout", requireRole("session"), async (c) => {
    await deleteSession(c.get("db"), authOf(c.get("auth")).sessionId);
    clearSessionCookie(c);
    return c.body(null, 204);
  })
  .post("/auth/logout-all", requireRole("session"), async (c) => {
    await deleteAllSessions(c.get("db"), authOf(c.get("auth")).user.id);
    clearSessionCookie(c);
    return c.body(null, 204);
  });

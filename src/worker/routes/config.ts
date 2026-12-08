/**
 * `GET /api/v1/config` (SPEC.md §4.7.2): public, non-secret settings the SPA
 * needs before sign-in. Identical for every visitor, so it is publicly cacheable.
 */
import { Hono } from "hono";
import { PRICE_MAX_CENTS, WANTED_MAX_ACTIVE } from "../../shared/constants.ts";
import type { PublicConfig } from "../../shared/schemas/common.ts";
import type { AppEnv } from "../env.ts";

export const configRoutes = new Hono<AppEnv>().get("/config", (c) => {
  const config = c.get("config");
  const body: PublicConfig = {
    turnstileSiteKey: config.TURNSTILE_SITE_KEY,
    vapidPublicKey: config.VAPID_PUBLIC_KEY,
    affiliateEnabled: config.AFFILIATE_ENABLED,
    quebecSignupsEnabled: config.QUEBEC_SIGNUPS_ENABLED,
    legal: {
      termsVersion: config.LEGAL_TERMS_VERSION,
      privacyVersion: config.LEGAL_PRIVACY_VERSION,
    },
    limits: {
      scansPerDay: config.SCAN_DAILY_LIMIT_PER_USER,
      wantedMax: WANTED_MAX_ACTIVE,
      priceMaxCents: PRICE_MAX_CENTS,
    },
  };
  c.header("Cache-Control", "public, max-age=300");
  return c.json(body);
});

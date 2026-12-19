/**
 * One-click digest unsubscribe (SPEC.md §4.7.17, §6.11.5, RFC 8058). The POST
 * is exempt from the Origin check (mail providers send it server-to-server); a
 * valid token can only switch off the digest of its own member.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { validate } from "../lib/validate.ts";
import { disableDigest } from "../services/digest.ts";
import { verifyUnsubscribeToken } from "../services/email/unsubscribe.ts";

const tokenQuerySchema = z.object({ token: z.string().min(1).max(512) });

async function unsubscribe(c: AppContext, token: string): Promise<void> {
  const key = c.get("config").UNSUBSCRIBE_SIGNING_KEY;
  const userId = key ? await verifyUnsubscribeToken(key, token) : null;
  if (!userId) throw new AppError("TOKEN_INVALID", "This unsubscribe link isn't valid.");
  await disableDigest(c.get("db"), userId, c.get("clock")());
}

const DONE_PAGE = `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Unsubscribed · Shelfdom</title></head>
<body style="font-family:Georgia,serif;background:#f6efdf;color:#2a1f16;padding:24px"><main style="max-width:480px;margin:0 auto"><h1 style="font-weight:normal">You're unsubscribed</h1><p style="font-family:Arial,sans-serif;font-size:16px;line-height:24px">You won't get the daily digest any more. You can turn it back on in your notification settings.</p><p style="font-family:Arial,sans-serif"><a href="/settings/notifications" style="color:#7b1e2b">Notification settings</a></p></main></body></html>`;

export const emailRoutes = new Hono<AppEnv>()
  .get("/email/unsubscribe", validate("query", tokenQuerySchema), async (c) => {
    await unsubscribe(c, c.req.valid("query").token);
    return c.get("auth")
      ? c.redirect("/settings/notifications?unsubscribed=1", 302)
      : c.html(DONE_PAGE);
  })
  .post("/email/unsubscribe", validate("query", tokenQuerySchema), async (c) => {
    await unsubscribe(c, c.req.valid("query").token);
    return c.json({ unsubscribed: true as const });
  });

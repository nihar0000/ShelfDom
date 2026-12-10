/**
 * Email sign-in links (SPEC.md §6.2, FR-AUTH-03 to 06, E-1.1, E-1.2, E-1.10).
 * - Token: 32 random bytes, base64url; only its SHA-256 (hex) is stored.
 * - Valid 15 minutes, single use; signing in voids every other outstanding
 *   token for the email.
 * - The link carries the token in the URL fragment, which never reaches a
 *   server or a `Referer` header; the SPA POSTs it after a tap.
 * - The response is identical whether or not the email has an account.
 */
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  EMAIL_SIGNIN_HARD_CAP,
  MAGIC_LINK_PER_EMAIL_15MIN,
  MAGIC_LINK_TTL_MIN,
} from "../../../shared/constants.ts";
import { MINUTE_MS } from "../../../shared/dates.ts";
import type { Db } from "../../db/client.ts";
import { emailTokens, type UserRow } from "../../db/schema.ts";
import type { AppConfig } from "../../env.ts";
import { AppError } from "../../lib/app-error.ts";
import { encodeBase64Url, randomBytes, sha256Hex } from "../../lib/crypto.ts";
import type { Logger } from "../../lib/logger.ts";
import { getCounter, incrementCounter } from "../counters.ts";
import type { EmailSender } from "../email/sender.ts";
import { magicLinkEmail } from "../email/templates.ts";
import { findOrCreateUser } from "./accounts.ts";

const TTL_MS = MAGIC_LINK_TTL_MIN * MINUTE_MS;
const WINDOW_MS = 15 * MINUTE_MS;

export interface RequestLinkInput {
  db: Db;
  config: AppConfig;
  sender: EmailSender | null;
  logger: Logger;
  email: string;
  next: string | null;
  now: number;
}

/** The sign-in URL; `next` rides in the fragment too, so it never hits a server. */
export function magicLinkUrl(appOrigin: string, token: string, next: string | null): string {
  const fragment = new URLSearchParams({ token });
  if (next) fragment.set("next", next);
  return `${appOrigin}/auth/verify#${fragment.toString()}`;
}

/**
 * Create and email a sign-in link. Throws `RATE_LIMITED` (with `retryAfter`
 * seconds in details) after 3 requests per email per 15 minutes, and
 * `EMAIL_UNAVAILABLE` when the daily email cap is reached or sending fails.
 */
export async function requestMagicLink(input: RequestLinkInput): Promise<void> {
  const { db, config, now } = input;
  const recent = await db
    .select({ createdAt: emailTokens.createdAt })
    .from(emailTokens)
    .where(and(eq(emailTokens.email, input.email), gt(emailTokens.createdAt, now - WINDOW_MS)))
    .orderBy(emailTokens.createdAt)
    .all();
  if (recent.length >= MAGIC_LINK_PER_EMAIL_15MIN) {
    const oldest = recent[0]?.createdAt ?? now;
    const retryAfter = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    throw new AppError("RATE_LIMITED", undefined, { retryAfter });
  }
  if (!input.sender || (await getCounter(db, "emails_sent", now)) >= EMAIL_SIGNIN_HARD_CAP) {
    throw new AppError("EMAIL_UNAVAILABLE");
  }

  const token = encodeBase64Url(randomBytes(32));
  const tokenHash = await sha256Hex(token);
  await db.insert(emailTokens).values({
    tokenHash,
    email: input.email,
    expiresAt: now + TTL_MS,
    createdAt: now,
  });
  try {
    await input.sender.send(
      magicLinkEmail({
        to: input.email,
        url: magicLinkUrl(config.APP_ORIGIN, token, input.next),
        validMinutes: MAGIC_LINK_TTL_MIN,
        mailingAddress: config.CONTACT_MAILING_ADDRESS,
      }),
    );
  } catch (error) {
    // An unsent token must not count toward the per-email limit.
    await db.delete(emailTokens).where(eq(emailTokens.tokenHash, tokenHash));
    input.logger.error("magic_link_send_failed", { error });
    throw new AppError("EMAIL_UNAVAILABLE");
  }
  await incrementCounter(db, "emails_sent", now);
}

/**
 * Consume a token and return the signed-in user. Expired, used and unknown
 * tokens all fail the same way (`TOKEN_INVALID`, E-1.1).
 */
export async function verifyMagicLink(
  db: Db,
  config: AppConfig,
  token: string,
  now: number,
): Promise<UserRow> {
  const tokenHash = await sha256Hex(token);
  // One conditional update makes the token single-use even under concurrent taps.
  const consumed = await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(emailTokens.tokenHash, tokenHash),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, now),
      ),
    )
    .returning({ email: emailTokens.email })
    .get();
  if (!consumed) throw new AppError("TOKEN_INVALID");
  await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(and(eq(emailTokens.email, consumed.email), isNull(emailTokens.usedAt)));
  return findOrCreateUser(db, config, consumed.email, now);
}

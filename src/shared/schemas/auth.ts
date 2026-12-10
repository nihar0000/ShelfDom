/**
 * Authentication request and response shapes (SPEC.md §2.6, §4.7.3).
 */
import { z } from "zod";
import { emailSchema, nextPathSchema, VALIDATION_MESSAGES } from "./common.ts";
import { meSchema } from "./me.ts";

export const magicLinkRequestSchema = z
  .object({
    email: emailSchema,
    turnstileToken: z
      .string({ error: VALIDATION_MESSAGES.turnstile })
      .min(1, { error: VALIDATION_MESSAGES.turnstile })
      .max(2048),
    next: nextPathSchema.optional(),
  })
  .strict();
export type MagicLinkRequest = z.infer<typeof magicLinkRequestSchema>;

/** The emailed token: 32 random bytes as base64url (FR-AUTH-03). */
export const magicLinkVerifySchema = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, { error: "Invalid token." }) })
  .strict();
export type MagicLinkVerify = z.infer<typeof magicLinkVerifySchema>;

export const magicLinkVerifyResponseSchema = z.object({ user: meSchema, next: z.string() });
export type MagicLinkVerifyResponse = z.infer<typeof magicLinkVerifyResponseSchema>;

export const sessionResponseSchema = z.object({ user: meSchema.nullable() });
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/** `GET /auth/google/start` query. */
export const googleStartQuerySchema = z.object({ next: nextPathSchema.optional() }).strict();

/** Sign-in error reasons shown on `/auth/error` (§4.7.3, E-1.3). */
export const AUTH_ERROR_REASONS = ["oauth_failed", "email_unverified"] as const;
export type AuthErrorReason = (typeof AUTH_ERROR_REASONS)[number];

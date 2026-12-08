/**
 * Shared response shapes used from M1 on (SPEC.md §4.6, §4.7.1, §4.7.2).
 * Zod schemas implement the normative TypeScript shapes; the client parses API
 * responses with them and the Worker builds its DTOs to match them.
 */
import { z } from "zod";
import { ERROR_CODES, type ErrorCode } from "../errors.ts";

const errorCodeSchema = z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]);

export const errorBodySchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "fail"]),
  version: z.string(),
  time: z.iso.datetime(),
  checks: z.object({ db: z.enum(["ok", "fail"]) }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const publicConfigSchema = z.object({
  turnstileSiteKey: z.string(),
  vapidPublicKey: z.string().nullable(),
  affiliateEnabled: z.boolean(),
  quebecSignupsEnabled: z.boolean(),
  legal: z.object({ termsVersion: z.string(), privacyVersion: z.string() }),
  limits: z.object({
    scansPerDay: z.number().int(),
    wantedMax: z.number().int(),
    priceMaxCents: z.number().int(),
  }),
});
export type PublicConfig = z.infer<typeof publicConfigSchema>;

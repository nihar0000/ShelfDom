/**
 * Shared response shapes used from M1 on (SPEC.md §4.6, §4.7.1, §4.7.2).
 * Zod schemas implement the normative TypeScript shapes; the client parses API
 * responses with them and the Worker builds its DTOs to match them.
 */
import { z } from "zod";
import { RADIUS_OPTIONS_KM } from "../constants.ts";
import { ERROR_CODES, type ErrorCode } from "../errors.ts";
import { hasControlChars, normalizeInput, stripZeroWidth } from "../text.ts";

// Zod's JIT probes `new Function`, which the CSP (§6.5) and the Workers runtime forbid;
// browsers report the blocked probe as a console error even though zod recovers.
z.config({ jitless: true });

/**
 * Field validation messages from §2.6, shared by the client (instant feedback)
 * and the server (authoritative). `src/web/i18n/en.ts` re-exports them.
 */
export const VALIDATION_MESSAGES = {
  confirmHandle: "Type your handle to confirm.",
  email: "Enter a valid email address.",
  turnstile: "Please complete the check and try again.",
  displayName: "Use 2–40 letters, numbers or spaces.",
  handle: "Use 3–20 lowercase letters, numbers or underscores.",
  handleTaken: "That handle is taken. Try one of these:",
  postalCode: "Enter a valid Canadian postal code, like M1B 2K3.",
  ageAttested: "Shelfdom is for adults 18 and older.",
  acceptTerms: "Please accept the Terms and Privacy Policy.",
  bio: "Keep your bio under 280 characters.",
  radius: "Choose a distance from the list.",
  condition: "Choose the book's condition.",
  askingPrice: "Enter a price between $0 and $1,000.",
  sellerNotes: "Keep notes under 500 characters.",
  locationHint: "Keep this under 80 characters.",
  shelfLabel: "Give this shelf a short name.",
  image: "This photo is too large.",
  isbn: "That isn't a valid ISBN.",
  query: "Type at least 2 characters.",
  wantedNote: "Keep notes under 200 characters.",
  offerAmount: "Offers must be between $1 and $1,000.",
  swapCopy: "Choose one of your available books.",
  offerMessage: "Keep your message under 500 characters.",
  counterAmount: "Enter a different amount.",
  messageBody: "Messages can be up to 2,000 characters.",
  rating: "Choose 1 to 5 stars.",
  reviewComment: "Keep reviews under 500 characters.",
  reportReason: "Choose a reason.",
  reportDetails: "Keep details under 1,000 characters.",
  loanBorrower: "Enter a name or a Shelfdom handle.",
  loanDue: "Pick a date within the next year.",
  loanNote: "Keep notes under 280 characters.",
  invalidText: "Remove special characters and try again.",
  required: "This field is required.",
} as const;

/**
 * A trimmed, NFC-normalized string with no control characters (§2.6, §6.4).
 * `multiline` allows newlines; `stripInvisible` removes zero-width characters
 * (handles and display names).
 */
export function cleanString(options: {
  min?: number;
  max: number;
  message?: string;
  multiline?: boolean;
  stripInvisible?: boolean;
}) {
  const message = options.message ?? VALIDATION_MESSAGES.invalidText;
  return z
    .string({ error: message })
    .transform((value) => {
      const normalized = normalizeInput(value);
      return options.stripInvisible ? stripZeroWidth(normalized) : normalized;
    })
    .refine((value) => !hasControlChars(value, { allowNewline: options.multiline ?? false }), {
      message: VALIDATION_MESSAGES.invalidText,
    })
    .refine((value) => value.length >= (options.min ?? 0) && value.length <= options.max, {
      message,
    });
}

/** Email (§2.6): 3 to 254 characters, valid syntax, lowercased. */
export const emailSchema = z
  .string({ error: VALIDATION_MESSAGES.email })
  .transform((value) => normalizeInput(value).toLowerCase())
  .pipe(z.email({ error: VALIDATION_MESSAGES.email }).min(3).max(254));

/** Full postal code or FSA (§2.6, case-insensitive). Existence is checked server-side. */
export const POSTAL_CODE_REGEX =
  /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$|^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]$/i;

export const postalCodeSchema = z
  .string({ error: VALIDATION_MESSAGES.postalCode })
  .transform((value) => normalizeInput(value).toUpperCase())
  .refine((value) => POSTAL_CODE_REGEX.test(value), { message: VALIDATION_MESSAGES.postalCode });

export const radiusSchema = z.union(
  RADIUS_OPTIONS_KM.map((km) => z.literal(km)) as unknown as [
    z.ZodLiteral<5>,
    z.ZodLiteral<10>,
    z.ZodLiteral<25>,
    z.ZodLiteral<50>,
    z.ZodLiteral<100>,
  ],
  { error: VALIDATION_MESSAGES.radius },
);

/**
 * A same-origin return path (§2.1 redirect rule 5, §6.5): starts with a single
 * "/", never "//" or "/\\", no control characters.
 */
export function isSafeNextPath(value: string): boolean {
  return (
    value.length <= 512 &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\") &&
    !value.includes("\\") &&
    !hasControlChars(value)
  );
}

export const nextPathSchema = z
  .string()
  .max(512)
  .refine(isSafeNextPath, { message: "Invalid path." });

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

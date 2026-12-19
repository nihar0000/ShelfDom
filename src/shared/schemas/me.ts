/**
 * Current-account shapes (SPEC.md §2.6, §4.7.1 `Me`, §4.7.4) and the handle
 * rules (§2.6, §13.6).
 */
import { z } from "zod";
import { CREST_TIER, PROFILE_VISIBILITY, USER_PLAN, USER_ROLE } from "../enums.ts";
import { stripZeroWidth } from "../text.ts";
import { cleanString, postalCodeSchema, radiusSchema, VALIDATION_MESSAGES } from "./common.ts";

/** §13.6: handles nobody may take. */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  "admin",
  "administrator",
  "shelfdom",
  "support",
  "help",
  "api",
  "app",
  "www",
  "mail",
  "root",
  "system",
  "moderator",
  "mod",
  "staff",
  "team",
  "official",
  "security",
  "privacy",
  "legal",
  "terms",
  "about",
  "contact",
  "settings",
  "login",
  "logout",
  "signup",
  "join",
  "explore",
  "library",
  "scan",
  "wanted",
  "offers",
  "trades",
  "messages",
  "loans",
  "notifications",
  "crest",
  "home",
  "me",
  "null",
  "undefined",
  "deleted",
  "former_member",
]);

export const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;

export function isReservedHandle(handle: string): boolean {
  return RESERVED_HANDLES.has(handle);
}

/**
 * Handle format (§2.6): 3–20 of [a-z0-9_] after lowercasing. Reserved and taken
 * handles are refused server-side with `409 HANDLE_TAKEN` and suggestions.
 */
export const handleSchema = z
  .string({ error: VALIDATION_MESSAGES.handle })
  .transform((value) => stripZeroWidth(value.normalize("NFC").trim()).toLowerCase())
  .refine((value) => HANDLE_PATTERN.test(value), { message: VALIDATION_MESSAGES.handle });

/** Turn a display name or typed handle into a handle base: a–z, 0–9 and "_". */
export function handleBase(input: string): string {
  const base = input
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 16)
    .replace(/_+$/, "");
  return base.length >= 3 ? base : `${base}${base ? "_" : ""}reader`.slice(0, 16);
}

/** Candidate handles derived from `input`, valid and not reserved, best first. */
export function handleCandidates(input: string): string[] {
  const base = handleBase(input);
  const words = base.split("_").filter(Boolean);
  const first = words[0] ?? base;
  const last = words.at(-1) ?? "";
  const randomSuffix = (): string =>
    String(100 + ((crypto.getRandomValues(new Uint16Array(1))[0] ?? 0) % 900));
  const candidates = [
    base,
    words.length > 1 ? `${first}${last}` : `${base}_reads`,
    words.length > 1 ? `${first}_${last.slice(0, 1)}` : `the_${base}`,
    `${base}_books`,
    `${base}${randomSuffix()}`,
    `${first}_${randomSuffix()}`,
    `${base}_${randomSuffix()}`,
    `${first}${randomSuffix()}${randomSuffix()}`,
  ];
  return [...new Set(candidates.map((handle) => handle.slice(0, 20)))].filter(
    (handle) => HANDLE_PATTERN.test(handle) && !isReservedHandle(handle),
  );
}

const DISPLAY_NAME_CHARS = /^[\p{L}\p{N} .'’-]+$/u;
const LOOKS_LIKE_URL = /(?:https?:|www\.|[\p{L}\p{N}-]+\.[a-z]{2,}(?:\/|$|\s))/iu;

/** Display name (§2.6): 2–40 letters, numbers, spaces, `.` `'` `-`; no URLs. */
export const displayNameSchema = cleanString({
  min: 2,
  max: 40,
  message: VALIDATION_MESSAGES.displayName,
  stripInvisible: true,
})
  .refine((value) => DISPLAY_NAME_CHARS.test(value), { message: VALIDATION_MESSAGES.displayName })
  .refine((value) => !LOOKS_LIKE_URL.test(value), { message: VALIDATION_MESSAGES.displayName })
  .transform((value) => value.replace(/\s+/g, " "));

export const bioSchema = cleanString({
  max: 280,
  message: VALIDATION_MESSAGES.bio,
  multiline: true,
});

export const notifyPrefsSchema = z
  .object({
    push: z
      .object({
        offers: z.boolean(),
        messages: z.boolean(),
        wanted: z.boolean(),
        loans: z.boolean(),
        trades: z.boolean(),
      })
      .strict(),
    digest: z.boolean(),
  })
  .strict();

/** `POST /me/onboarding` (§4.7.4, FR-ONB-01). */
export const onboardingRequestSchema = z
  .object({
    displayName: displayNameSchema,
    handle: handleSchema,
    postalCode: postalCodeSchema,
    ageAttested: z.literal(true, { error: VALIDATION_MESSAGES.ageAttested }),
    acceptTerms: z.literal(true, { error: VALIDATION_MESSAGES.acceptTerms }),
    termsVersion: z.string().min(1).max(32),
    privacyVersion: z.string().min(1).max(32),
    marketingOptIn: z.boolean().default(false),
  })
  .strict();
export type OnboardingRequest = z.input<typeof onboardingRequestSchema>;

/** `POST /me/waitlist` (§4.7.4, E-1.6). */
export const waitlistRequestSchema = z
  .object({ postalCode: postalCodeSchema, consent: z.literal(true) })
  .strict();

/** `PATCH /me` (§4.7.4): any of these fields, at least one. */
export const patchMeSchema = z
  .object({
    displayName: displayNameSchema,
    bio: bioSchema.nullable(),
    handle: handleSchema,
    postalCode: postalCodeSchema,
    defaultRadiusKm: radiusSchema,
    profileVisibility: z.enum(PROFILE_VISIBILITY),
    shelfPublic: z.boolean(),
    useGooglePhoto: z.boolean(),
    crestSeed: z.number().int().min(0).max(0xffff_ffff),
    notifyPrefs: notifyPrefsSchema,
    marketingOptIn: z.boolean(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });
export type PatchMe = z.input<typeof patchMeSchema>;

export const handleAvailableQuerySchema = z.object({ handle: z.string().max(64) }).strict();

export const handleAvailableResponseSchema = z.object({
  available: z.boolean(),
  suggestions: z.array(z.string()),
});
export type HandleAvailableResponse = z.infer<typeof handleAvailableResponseSchema>;

// §4.7.1 shared shapes used by Me.

export const avatarSchema = z.object({
  kind: z.enum(["crest", "photo"]),
  crestSeed: z.number().int(),
  photoUrl: z.string().nullable(),
});
export type Avatar = z.infer<typeof avatarSchema>;

export const userPublicSchema = z.object({
  id: z.string(),
  handle: z.string(),
  displayName: z.string(),
  areaLabel: z.string().nullable(),
  memberSince: z.iso.datetime(),
  avatar: avatarSchema,
  rating: z.object({ average: z.number().nullable(), count: z.number().int() }),
  tradesCompleted: z.number().int(),
  crestTier: z.enum(CREST_TIER).nullable(),
});
export type UserPublic = z.infer<typeof userPublicSchema>;

/** A deleted or purged member, shown without identity (§4.7.1, §6.11). */
export const formerMemberSchema = z.object({
  id: z.null(),
  handle: z.null(),
  displayName: z.literal("Former member"),
});
export type FormerMember = z.infer<typeof formerMemberSchema>;
export const FORMER_MEMBER: FormerMember = { id: null, handle: null, displayName: "Former member" };

export const userOrFormerSchema = z.union([userPublicSchema, formerMemberSchema]);
export type UserOrFormer = z.infer<typeof userOrFormerSchema>;

/**
 * `Me` (§4.7.1). A pending user has no handle or display name yet, so those are
 * empty strings until onboarding completes.
 */
export const meSchema = userPublicSchema.extend({
  email: z.string(),
  status: z.enum(["pending_onboarding", "active", "suspended"]),
  role: z.enum(USER_ROLE),
  fsa: z.string().nullable(),
  defaultRadiusKm: radiusSchema,
  profileVisibility: z.enum(PROFILE_VISIBILITY),
  shelfPublic: z.boolean(),
  bio: z.string().nullable(),
  plan: z.enum(USER_PLAN),
  useGooglePhoto: z.boolean(),
  notifyPrefs: notifyPrefsSchema,
  marketingOptIn: z.boolean(),
  scanNoticeAcknowledged: z.boolean(),
  limits: z.object({
    scansPerDay: z.number().int(),
    scansUsedToday: z.number().int(),
    wantedMax: z.number().int(),
    wantedActive: z.number().int(),
  }),
  handleChangeAvailableAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Me = z.infer<typeof meSchema>;

/** `GET /geo/fsa/:code` response (§4.7.2). */
export const fsaResponseSchema = z.object({
  fsa: z.string(),
  areaLabel: z.string(),
  province: z.string(),
  quebec: z.boolean(),
});
export type FsaResponse = z.infer<typeof fsaResponseSchema>;

/** `DELETE /me` (§4.7.4): the handle, or the email address for a pending account. */
export const deleteAccountSchema = z.object({
  confirmHandle: z.string().trim().min(1, VALIDATION_MESSAGES.confirmHandle).max(254),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

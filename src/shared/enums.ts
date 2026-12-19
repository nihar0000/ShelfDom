/**
 * Enumerations (SPEC.md §4.3, authoritative).
 * Each enum is a readonly tuple so it can drive Zod schemas, SQL CHECK constraints
 * and TypeScript unions from one definition.
 */

export const USER_STATUS = ["pending_onboarding", "active", "suspended", "deleted"] as const;
export const USER_ROLE = ["member", "admin"] as const;
export const PROFILE_VISIBILITY = ["public", "members", "hidden"] as const;
export const USER_PLAN = ["free", "patron"] as const;
export const COPY_VISIBILITY = ["private", "open_to_offers", "for_sale"] as const;
export const COPY_AVAILABILITY = [
  "available",
  "reserved",
  "lent",
  "sold",
  "traded",
  "removed",
] as const;
/** Ordered best to worst. */
export const COPY_CONDITION = ["new", "like_new", "very_good", "good", "acceptable"] as const;
export const COPY_ADDED_VIA = ["shelf_scan", "barcode", "search", "trade"] as const;
export const EDITION_FORMAT = ["hardcover", "paperback", "mass_market", "other"] as const;
export const SCAN_STATUS = [
  "extracting",
  "resolving",
  "ready",
  "confirmed",
  "failed",
  "expired",
] as const;
export const SCAN_IMAGE_QUALITY = ["good", "blurry", "too_dark", "no_books"] as const;
export const SCAN_ITEM_STATUS = [
  "pending",
  "matched",
  "needs_review",
  "unmatched",
  "added",
  "skipped",
] as const;
export const WANTED_STATUS = ["active", "fulfilled", "removed"] as const;
export const WANTED_ALERT_MODE = ["instant", "in_app", "digest"] as const;
export const OFFER_KIND = ["cash", "swap"] as const;
export const OFFER_STATUS = [
  "pending",
  "accepted",
  "declined",
  "countered",
  "withdrawn",
  "expired",
  "superseded",
] as const;
export const OFFER_DECLINE_REASON = ["too_low", "not_selling", "unavailable", "other"] as const;
export const TRADE_STATUS = ["arranging", "completed", "cancelled", "unconfirmed"] as const;
export const TRADE_CANCEL_REASON = ["no_show", "changed_mind", "item_issue", "other"] as const;
export const LOAN_STATUS = ["active", "returned"] as const;
export const MESSAGE_KIND = ["text", "system"] as const;
export const REPORT_TARGET_TYPE = ["user", "copy", "message", "review"] as const;
export const REPORT_REASON = [
  "spam",
  "scam_or_fraud",
  "harassment",
  "prohibited_item",
  "counterfeit",
  "underage",
  "offensive",
  "other",
] as const;
/** Reasons for reporting a Tale (§4.7.6, FR-SAFE-01). */
export const TALE_REPORT_REASON = ["inaccurate", "spoiler", "offensive", "other"] as const;
/** Every stored target and reason: member reports plus Tale reports (SPEC 1.0.8). */
export const REPORT_TARGET_TYPE_STORED = [...REPORT_TARGET_TYPE, "tale"] as const;
export const REPORT_REASON_STORED = [...REPORT_REASON, "inaccurate", "spoiler"] as const;
export const REPORT_STATUS = ["open", "actioned", "dismissed"] as const;
export const REPORT_RESOLUTION = [
  "dismissed",
  "content_removed",
  "user_warned",
  "user_suspended",
] as const;
export const TALE_STATUS = ["generating", "ready", "unavailable"] as const;
export const CREST_TIER = ["squire", "knight", "baron", "duke", "sovereign"] as const;
export const DEMAND_LEVEL = ["quiet", "stirring", "in_demand", "hot"] as const;

export type UserStatus = (typeof USER_STATUS)[number];
export type UserRole = (typeof USER_ROLE)[number];
export type ProfileVisibility = (typeof PROFILE_VISIBILITY)[number];
export type UserPlan = (typeof USER_PLAN)[number];
export type CopyVisibility = (typeof COPY_VISIBILITY)[number];
export type CopyAvailability = (typeof COPY_AVAILABILITY)[number];
export type CopyCondition = (typeof COPY_CONDITION)[number];
export type CopyAddedVia = (typeof COPY_ADDED_VIA)[number];
export type EditionFormat = (typeof EDITION_FORMAT)[number];
export type ScanStatus = (typeof SCAN_STATUS)[number];
export type ScanImageQuality = (typeof SCAN_IMAGE_QUALITY)[number];
export type ScanItemStatus = (typeof SCAN_ITEM_STATUS)[number];
export type WantedStatus = (typeof WANTED_STATUS)[number];
export type WantedAlertMode = (typeof WANTED_ALERT_MODE)[number];
export type OfferKind = (typeof OFFER_KIND)[number];
export type OfferStatus = (typeof OFFER_STATUS)[number];
export type OfferDeclineReason = (typeof OFFER_DECLINE_REASON)[number];
export type TradeStatus = (typeof TRADE_STATUS)[number];
export type TradeCancelReason = (typeof TRADE_CANCEL_REASON)[number];
export type LoanStatus = (typeof LOAN_STATUS)[number];
export type MessageKind = (typeof MESSAGE_KIND)[number];
export type ReportTargetType = (typeof REPORT_TARGET_TYPE)[number];
export type ReportReason = (typeof REPORT_REASON)[number];
export type ReportStatus = (typeof REPORT_STATUS)[number];
export type ReportResolution = (typeof REPORT_RESOLUTION)[number];
export type TaleStatus = (typeof TALE_STATUS)[number];
export type CrestTier = (typeof CREST_TIER)[number];
export type DemandLevel = (typeof DEMAND_LEVEL)[number];

/** Type guard for any of the enum tuples above. */
export function isEnumValue<const T extends readonly string[]>(
  values: T,
  value: unknown,
): value is T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

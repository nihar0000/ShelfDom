/**
 * API error codes, HTTP statuses and default English messages (SPEC.md §13.7).
 * Generated from the spec table; keep in sync with §13.7. Placeholders in braces
 * are filled from the error `details` by the client.
 */

export const ERROR_CODES = {
  VALIDATION_FAILED: { status: 400, message: "Some fields need attention." },
  QUERY_TOO_SHORT: { status: 400, message: "Type at least 2 characters." },
  POSTAL_CODE_INVALID: {
    status: 400,
    message: "Enter a valid Canadian postal code, like M1B 2K3.",
  },
  ISBN_INVALID: { status: 400, message: "That isn't a valid ISBN." },
  IMAGE_INVALID: { status: 400, message: "That file isn't a supported photo." },
  TOKEN_INVALID: { status: 400, message: "This sign-in link has expired or was already used." },
  TURNSTILE_FAILED: { status: 400, message: "Please complete the check and try again." },
  CONDITION_REQUIRED: { status: 400, message: "Choose the book's condition." },
  PRICE_REQUIRED: { status: 400, message: "Enter a price for books marked For sale." },
  AMOUNT_UNCHANGED: { status: 400, message: "Enter a different amount." },
  CONFIRMATION_MISMATCH: { status: 400, message: "Type your handle exactly to confirm." },
  LOCATION_REQUIRED: { status: 400, message: "Enter a postal code to see books near you." },
  PUSH_ENDPOINT_INVALID: { status: 400, message: "This device can't receive notifications." },
  UNAUTHENTICATED: { status: 401, message: "Please sign in." },
  FORBIDDEN: { status: 403, message: "You can't do that." },
  CSRF_REJECTED: {
    status: 403,
    message: "Request blocked for your security. Refresh and try again.",
  },
  ONBOARDING_REQUIRED: { status: 403, message: "Finish setting up your profile first." },
  ACCOUNT_SUSPENDED: { status: 403, message: "Your account is suspended." },
  REGION_NOT_AVAILABLE: { status: 403, message: "Shelfdom isn't available in Quebec yet." },
  BLOCKED: { status: 403, message: "You can't interact with this member." },
  NOT_RECIPIENT: { status: 403, message: "Only the person receiving this offer can respond." },
  NOT_PROPOSER: { status: 403, message: "Only the person who made this offer can withdraw it." },
  NOT_FOUND: { status: 404, message: "We couldn't find that." },
  WORK_NOT_FOUND: { status: 404, message: "We couldn't find that book." },
  BOOK_NOT_FOUND: { status: 404, message: "We couldn't find a book with that ISBN." },
  LISTING_NOT_FOUND: { status: 404, message: "That listing isn't available." },
  FSA_NOT_FOUND: { status: 404, message: "We don't recognize that postal code." },
  BORROWER_NOT_FOUND: { status: 404, message: "No member has that handle." },
  TALE_NOT_FOUND: { status: 404, message: "No tale has been written for this book yet." },
  HANDLE_TAKEN: { status: 409, message: "That handle is taken." },
  HANDLE_COOLDOWN: { status: 409, message: "You can change your handle again on {date}." },
  TERMS_VERSION_STALE: {
    status: 409,
    message: "Our terms have changed. Please review them again.",
  },
  LAST_ADMIN: { status: 409, message: "Add another admin before deleting this account." },
  COPY_RESERVED: { status: 409, message: "This book is in an active trade." },
  COPY_NOT_AVAILABLE: { status: 409, message: "This book isn't available right now." },
  COPY_UNAVAILABLE: { status: 409, message: "This book is no longer available." },
  LIBRARY_LIMIT: { status: 409, message: "Your library has reached 5,000 books." },
  SCAN_NOTICE_REQUIRED: { status: 409, message: "Please read the photo notice first." },
  SCAN_NOT_READY: { status: 409, message: "This scan is still being read." },
  WANTED_DUPLICATE: { status: 409, message: "This book is already on your wanted list." },
  WANTED_LIMIT: { status: 409, message: "Your wanted list is full (50 books)." },
  SAVED_LIMIT: { status: 409, message: "You've saved the maximum of 200 listings." },
  CANNOT_OFFER_OWN_COPY: { status: 409, message: "You can't make an offer on your own book." },
  OFFER_ALREADY_OPEN: { status: 409, message: "You already have an open offer on this book." },
  OFFER_LIMIT: {
    status: 409,
    message: "You have 20 open offers. Wait for replies or withdraw one.",
  },
  OFFER_NOT_PENDING: { status: 409, message: "This offer is no longer open." },
  OFFER_COUNTER_LIMIT: {
    status: 409,
    message: "This negotiation has reached its counter-offer limit.",
  },
  SWAP_NOT_COUNTERABLE: { status: 409, message: "Swap offers can only be accepted or declined." },
  SWAP_COPY_INVALID: { status: 409, message: "Choose one of your available books to swap." },
  TRADE_NOT_ARRANGING: { status: 409, message: "This trade is already closed." },
  REVIEW_NOT_ALLOWED: {
    status: 409,
    message: "Reviews open after a completed trade, for 30 days.",
  },
  REVIEW_EXISTS: { status: 409, message: "You've already reviewed this trade." },
  REVIEW_EDIT_WINDOW_CLOSED: {
    status: 409,
    message: "Reviews can only be changed within 48 hours.",
  },
  CONVERSATION_READ_ONLY: { status: 409, message: "This conversation is closed." },
  CANNOT_MESSAGE_SELF: { status: 409, message: "You can't message yourself." },
  CANNOT_BLOCK_SELF: { status: 409, message: "You can't block yourself." },
  LOAN_NOT_ACTIVE: { status: 409, message: "This loan is already closed." },
  LOAN_ACTIVE: { status: 409, message: "Mark the book as returned first." },
  REPORT_DUPLICATE: { status: 409, message: "You've already reported this." },
  REPORT_NOT_OPEN: { status: 409, message: "This report is already resolved." },
  CANNOT_SUSPEND_ADMIN: { status: 409, message: "Admins can't be suspended." },
  NOT_SUSPENDED: { status: 409, message: "This member isn't suspended." },
  TALE_RETRY_LATER: { status: 409, message: "We'll try writing this tale again after {date}." },
  LISTING_GONE: { status: 410, message: "This book has found a new home." },
  PAYLOAD_TOO_LARGE: { status: 413, message: "This photo is too large." },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: "Use a JPEG or WebP photo." },
  IDEMPOTENCY_KEY_REUSED: {
    status: 422,
    message: "This request key was already used for something else.",
  },
  RATE_LIMITED: { status: 429, message: "Slow down a little and try again in a moment." },
  SCAN_QUOTA_EXCEEDED: { status: 429, message: "You've used today's scans. They reset at {time}." },
  CONVERSATION_LIMIT: {
    status: 429,
    message: "You've started the maximum number of conversations today.",
  },
  NEW_ACCOUNT_LIMIT: {
    status: 429,
    message: "New accounts have a daily limit. Try again tomorrow.",
  },
  EXPORT_COOLDOWN: { status: 429, message: "You can download your data once every 24 hours." },
  INTERNAL: { status: 500, message: "Something went wrong on our side. Please try again." },
  CONFIG_INVALID: { status: 500, message: "Something went wrong on our side. Please try again." },
  UPSTREAM_FAILED: { status: 502, message: "Book search is having trouble. Try again shortly." },
  AI_FAILED: { status: 502, message: "We couldn't read this photo. Please try again." },
  AI_BUDGET_EXHAUSTED: {
    status: 503,
    message: "Our scribes are resting for today. Try again tomorrow.",
  },
  EMAIL_UNAVAILABLE: {
    status: 503,
    message: "Email sign-in is busy right now. Please continue with Google or try again later.",
  },
  SERVICE_UNAVAILABLE: { status: 503, message: "Shelfdom is briefly unavailable." },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CODES;
export type ErrorStatus = (typeof ERROR_CODES)[ErrorCode]["status"];

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.hasOwn(ERROR_CODES, value);
}

export function errorStatus(code: ErrorCode): ErrorStatus {
  return ERROR_CODES[code].status;
}

/** Default English messages keyed by code, used by the API and `src/web/i18n/en.ts`. */
export const ERROR_MESSAGES_EN: Readonly<Record<ErrorCode, string>> = Object.fromEntries(
  Object.entries(ERROR_CODES).map(([code, def]) => [code, def.message]),
) as Record<ErrorCode, string>;

/** One field error inside `details` of `VALIDATION_FAILED` (§4.6). */
export interface FieldError {
  path: string;
  message: string;
}

/** The error envelope every API error uses (§4.6). */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

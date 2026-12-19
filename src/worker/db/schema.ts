/**
 * Drizzle table definitions mirroring the normative SQL in SPEC.md §4.4
 * (`migrations/0000_init.sql`, `0001_fts.sql`). The migrations are the source
 * of truth and Drizzle never creates tables: CHECK constraints live in the SQL
 * only, while columns, nullability, defaults, keys, foreign keys and indexes are
 * mirrored here. `tests/integration/schema-drift.test.ts` fails if the two differ.
 */
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  COPY_ADDED_VIA,
  COPY_AVAILABILITY,
  COPY_CONDITION,
  COPY_VISIBILITY,
  CREST_TIER,
  EDITION_FORMAT,
  LOAN_STATUS,
  MESSAGE_KIND,
  OFFER_DECLINE_REASON,
  OFFER_KIND,
  OFFER_STATUS,
  PROFILE_VISIBILITY,
  REPORT_REASON_STORED,
  REPORT_RESOLUTION,
  REPORT_STATUS,
  REPORT_TARGET_TYPE_STORED,
  SCAN_IMAGE_QUALITY,
  SCAN_ITEM_STATUS,
  SCAN_STATUS,
  TALE_STATUS,
  TRADE_CANCEL_REASON,
  TRADE_STATUS,
  USER_PLAN,
  USER_ROLE,
  USER_STATUS,
  WANTED_ALERT_MODE,
  WANTED_STATUS,
} from "../../shared/enums.ts";

/** `users.notify_prefs` (§4.4.1, §4.7.1 `Me.notifyPrefs`). */
export interface NotifyPrefs {
  push: { offers: boolean; messages: boolean; wanted: boolean; loans: boolean; trades: boolean };
  digest: boolean;
}

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = {
  push: { offers: true, messages: true, wanted: true, loans: true, trades: true },
  digest: false,
};

const bool = (name: string) => integer(name, { mode: "boolean" });

// §4.4.1 Identity and access

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    emailVerifiedAt: integer("email_verified_at").notNull(),
    status: text("status", { enum: USER_STATUS }).notNull().default("pending_onboarding"),
    role: text("role", { enum: USER_ROLE }).notNull().default("member"),
    displayName: text("display_name"),
    handle: text("handle").unique(),
    handleChangedAt: integer("handle_changed_at"),
    bio: text("bio"),
    fsa: text("fsa"),
    defaultRadiusKm: integer("default_radius_km").notNull().default(25),
    profileVisibility: text("profile_visibility", { enum: PROFILE_VISIBILITY })
      .notNull()
      .default("members"),
    shelfPublic: bool("shelf_public").notNull().default(false),
    crestSeed: integer("crest_seed").notNull(),
    useGooglePhoto: bool("use_google_photo").notNull().default(false),
    googlePhotoUrl: text("google_photo_url"),
    plan: text("plan", { enum: USER_PLAN }).notNull().default("free"),
    ageAttestedAt: integer("age_attested_at"),
    termsVersion: text("terms_version"),
    privacyVersion: text("privacy_version"),
    termsAcceptedAt: integer("terms_accepted_at"),
    marketingOptIn: bool("marketing_opt_in").notNull().default(false),
    marketingOptInAt: integer("marketing_opt_in_at"),
    scanNoticeAckAt: integer("scan_notice_ack_at"),
    notifyPrefs: text("notify_prefs", { mode: "json" })
      .$type<NotifyPrefs>()
      .notNull()
      .default(DEFAULT_NOTIFY_PREFS),
    crestDirty: bool("crest_dirty").notNull().default(true),
    lastActiveAt: integer("last_active_at"),
    lastExportAt: integer("last_export_at"),
    suspendedReason: text("suspended_reason"),
    deletedAt: integer("deleted_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_users_status").on(t.status),
    index("idx_users_deleted_at").on(t.deletedAt).where(sql`status = 'deleted'`),
  ],
);

export const oauthAccounts = sqliteTable(
  "oauth_accounts",
  {
    provider: text("provider", { enum: ["google"] }).notNull(),
    providerUserId: text("provider_user_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerUserId] }),
    index("idx_oauth_user").on(t.userId),
  ],
);

export const sessions = sqliteTable(
  "sessions",
  {
    /** Hex SHA-256 of the session token; the token itself is never stored. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
    userAgent: text("user_agent"),
  },
  (t) => [index("idx_sessions_user").on(t.userId), index("idx_sessions_expires").on(t.expiresAt)],
);

export const emailTokens = sqliteTable(
  "email_tokens",
  {
    /** Hex SHA-256 of the emailed token. */
    tokenHash: text("token_hash").primaryKey(),
    email: text("email").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_email_tokens_email_created").on(t.email, t.createdAt),
    index("idx_email_tokens_created").on(t.createdAt),
  ],
);

export const handleReservations = sqliteTable("handle_reservations", {
  handle: text("handle").primaryKey(),
  releasedBy: text("released_by").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
});

export const waitlistEntries = sqliteTable("waitlist_entries", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  fsa: text("fsa").notNull(),
  consentAt: integer("consent_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

// §4.4.2 Catalogue

export const works = sqliteTable(
  "works",
  {
    rid: integer("rid").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    olWorkKey: text("ol_work_key").unique(),
    googleVolumeId: text("google_volume_id").unique(),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    authors: text("authors", { mode: "json" }).$type<string[]>().notNull().default([]),
    authorDisplay: text("author_display").notNull().default(""),
    firstPublishYear: integer("first_publish_year"),
    coverId: integer("cover_id"),
    coverUrl: text("cover_url"),
    description: text("description"),
    subjects: text("subjects", { mode: "json" }).$type<string[]>().notNull().default([]),
    readinglogCount: integer("readinglog_count"),
    ratingsCount: integer("ratings_count"),
    editionCount: integer("edition_count"),
    rarity: real("rarity"),
    normTitle: text("norm_title").notNull(),
    normKey: text("norm_key").notNull(),
    slug: text("slug").notNull(),
    source: text("source", { enum: ["openlibrary", "googlebooks"] }).notNull(),
    fetchedAt: integer("fetched_at").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("idx_works_norm_key").on(t.normKey), index("idx_works_norm_title").on(t.normTitle)],
);

export const editions = sqliteTable(
  "editions",
  {
    id: text("id").primaryKey(),
    workId: text("work_id")
      .notNull()
      .references(() => works.id, { onDelete: "cascade" }),
    isbn13: text("isbn13").unique(),
    isbn10: text("isbn10"),
    olEditionKey: text("ol_edition_key").unique(),
    title: text("title"),
    publisher: text("publisher"),
    publishDate: text("publish_date"),
    pageCount: integer("page_count"),
    format: text("format", { enum: EDITION_FORMAT }),
    coverId: integer("cover_id"),
    fetchedAt: integer("fetched_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_editions_work").on(t.workId)],
);

export const tales = sqliteTable("tales", {
  workId: text("work_id")
    .primaryKey()
    .references(() => works.id, { onDelete: "cascade" }),
  status: text("status", { enum: TALE_STATUS }).notNull(),
  hook: text("hook"),
  facts: text("facts", { mode: "json" }).$type<string[]>(),
  backstory: text("backstory"),
  sources: text("sources", { mode: "json" }).$type<
    { title: string; url: string; licence: string }[]
  >(),
  model: text("model"),
  attempts: integer("attempts").notNull().default(0),
  reportCount: integer("report_count").notNull().default(0),
  generatedAt: integer("generated_at"),
  retryAfter: integer("retry_after"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// §4.4.3 Library and scans

export const scans = sqliteTable(
  "scans",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    shelfLabel: text("shelf_label").notNull(),
    status: text("status", { enum: SCAN_STATUS }).notNull(),
    imageQuality: text("image_quality", { enum: SCAN_IMAGE_QUALITY }),
    detectedCount: integer("detected_count").notNull().default(0),
    resolvedCount: integer("resolved_count").notNull().default(0),
    maxRow: integer("max_row"),
    model: text("model"),
    latencyMs: integer("latency_ms"),
    errorCode: text("error_code"),
    countsTowardQuota: bool("counts_toward_quota").notNull().default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_scans_owner_created").on(t.ownerId, sql`${t.createdAt} DESC`),
    index("idx_scans_status_created").on(t.status, t.createdAt),
  ],
);

export const copies = sqliteTable(
  "copies",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workId: text("work_id")
      .notNull()
      .references(() => works.id),
    editionId: text("edition_id").references(() => editions.id),
    /** Copy of `users.fsa` for geo queries. */
    ownerFsa: text("owner_fsa").notNull(),
    visibility: text("visibility", { enum: COPY_VISIBILITY }).notNull().default("private"),
    availability: text("availability", { enum: COPY_AVAILABILITY }).notNull().default("available"),
    condition: text("condition", { enum: COPY_CONDITION }),
    askingPriceCents: integer("asking_price_cents"),
    sellerNotes: text("seller_notes"),
    locationHint: text("location_hint"),
    hiddenFromProfile: bool("hidden_from_profile").notNull().default(false),
    addedVia: text("added_via", { enum: COPY_ADDED_VIA }).notNull(),
    scanId: text("scan_id").references(() => scans.id, { onDelete: "set null" }),
    listedAt: integer("listed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_copies_owner_created").on(t.ownerId, sql`${t.createdAt} DESC`),
    index("idx_copies_owner_work").on(t.ownerId, t.workId),
    index("idx_copies_listing_geo")
      .on(t.ownerFsa, sql`${t.listedAt} DESC`)
      .where(sql`availability = 'available' AND visibility <> 'private'`),
    index("idx_copies_listing_work")
      .on(t.workId, t.ownerFsa)
      .where(sql`availability = 'available' AND visibility <> 'private'`),
  ],
);

export const scanItems = sqliteTable(
  "scan_items",
  {
    id: text("id").primaryKey(),
    scanId: text("scan_id")
      .notNull()
      .references(() => scans.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    rawTitle: text("raw_title").notNull(),
    rawAuthor: text("raw_author"),
    aiConfidence: real("ai_confidence").notNull(),
    rowIndex: integer("row_index").notNull(),
    orderInRow: integer("order_in_row").notNull(),
    matchWorkId: text("match_work_id").references(() => works.id),
    matchScore: integer("match_score"),
    status: text("status", { enum: SCAN_ITEM_STATUS }).notNull().default("pending"),
    isDuplicate: bool("is_duplicate").notNull().default(false),
    createdCopyId: text("created_copy_id").references((): AnySQLiteColumn => copies.id, {
      onDelete: "set null",
    }),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [unique().on(t.scanId, t.position)],
);

export const savedCopies = sqliteTable(
  "saved_copies",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.copyId] }), index("idx_saved_copy").on(t.copyId)],
);

export const copyViews = sqliteTable(
  "copy_views",
  {
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id, { onDelete: "cascade" }),
    viewerId: text("viewer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.copyId, t.viewerId, t.day] }),
    index("idx_copy_views_day").on(t.day),
  ],
);

// §4.4.4 Wanted list, marketplace and messaging

export const wantedItems = sqliteTable(
  "wanted_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workId: text("work_id")
      .notNull()
      .references(() => works.id),
    maxPriceCents: integer("max_price_cents"),
    radiusKm: integer("radius_km").notNull(),
    note: text("note"),
    alertMode: text("alert_mode", { enum: WANTED_ALERT_MODE }).notNull().default("instant"),
    status: text("status", { enum: WANTED_STATUS }).notNull().default("active"),
    fulfilledAt: integer("fulfilled_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_wanted_active").on(t.userId, t.workId).where(sql`status = 'active'`),
    index("idx_wanted_work_active").on(t.workId).where(sql`status = 'active'`),
    index("idx_wanted_user_created").on(t.userId, sql`${t.createdAt} DESC`),
  ],
);

export const wantedNotifications = sqliteTable(
  "wanted_notifications",
  {
    wantedId: text("wanted_id")
      .notNull()
      .references(() => wantedItems.id, { onDelete: "cascade" }),
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id, { onDelete: "cascade" }),
    /** false = recorded as already seen (FR-WANT-05). */
    notified: bool("notified").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.wantedId, t.copyId] })],
);

export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id, { onDelete: "cascade" }),
    sellerId: text("seller_id").references(() => users.id, { onDelete: "set null" }),
    buyerId: text("buyer_id").references(() => users.id, { onDelete: "set null" }),
    lastMessageAt: integer("last_message_at").notNull(),
    lastMessagePreview: text("last_message_preview"),
    sellerLastReadId: text("seller_last_read_id"),
    buyerLastReadId: text("buyer_last_read_id"),
    /** Read-only from this time (FR-MSG-02). */
    closedAt: integer("closed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    unique().on(t.copyId, t.buyerId),
    index("idx_conv_seller").on(t.sellerId, sql`${t.lastMessageAt} DESC`),
    index("idx_conv_buyer").on(t.buyerId, sql`${t.lastMessageAt} DESC`),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    /** ULID: the ordering key. */
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    /** NULL for system messages. */
    senderId: text("sender_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind", { enum: MESSAGE_KIND }).notNull().default("text"),
    body: text("body").notNull(),
    clientId: text("client_id"),
    systemEvent: text("system_event"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    unique().on(t.conversationId, t.senderId, t.clientId),
    index("idx_messages_conv").on(t.conversationId, t.id),
  ],
);

export const offers = sqliteTable(
  "offers",
  {
    id: text("id").primaryKey(),
    /** ID of the round-1 offer. */
    negotiationId: text("negotiation_id").notNull(),
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id),
    buyerId: text("buyer_id").references(() => users.id, { onDelete: "set null" }),
    sellerId: text("seller_id").references(() => users.id, { onDelete: "set null" }),
    proposerId: text("proposer_id").references(() => users.id, { onDelete: "set null" }),
    recipientId: text("recipient_id").references(() => users.id, { onDelete: "set null" }),
    round: integer("round").notNull(),
    kind: text("kind", { enum: OFFER_KIND }).notNull(),
    amountCents: integer("amount_cents"),
    swapCopyId: text("swap_copy_id").references(() => copies.id),
    message: text("message"),
    status: text("status", { enum: OFFER_STATUS }).notNull().default("pending"),
    declineReason: text("decline_reason", { enum: OFFER_DECLINE_REASON }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    expiresAt: integer("expires_at").notNull(),
    respondedAt: integer("responded_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_offers_pending_per_buyer")
      .on(t.copyId, t.buyerId)
      .where(sql`status = 'pending'`),
    index("idx_offers_copy_status").on(t.copyId, t.status),
    index("idx_offers_swap_copy").on(t.swapCopyId).where(sql`status = 'pending'`),
    index("idx_offers_buyer").on(t.buyerId, sql`${t.createdAt} DESC`),
    index("idx_offers_seller").on(t.sellerId, sql`${t.createdAt} DESC`),
    index("idx_offers_recipient_open").on(t.recipientId).where(sql`status = 'pending'`),
    index("idx_offers_expiry").on(t.expiresAt).where(sql`status = 'pending'`),
    index("idx_offers_negotiation").on(t.negotiationId, t.round),
  ],
);

export const trades = sqliteTable(
  "trades",
  {
    id: text("id").primaryKey(),
    offerId: text("offer_id")
      .notNull()
      .unique()
      .references(() => offers.id),
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id),
    swapCopyId: text("swap_copy_id").references(() => copies.id),
    sellerId: text("seller_id").references(() => users.id, { onDelete: "set null" }),
    buyerId: text("buyer_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind", { enum: OFFER_KIND }).notNull(),
    amountCents: integer("amount_cents"),
    status: text("status", { enum: TRADE_STATUS }).notNull().default("arranging"),
    sellerConfirmedAt: integer("seller_confirmed_at"),
    buyerConfirmedAt: integer("buyer_confirmed_at"),
    sellerAddToShelf: bool("seller_add_to_shelf").notNull().default(true),
    buyerAddToShelf: bool("buyer_add_to_shelf").notNull().default(true),
    reminderCount: integer("reminder_count").notNull().default(0),
    cancelledBy: text("cancelled_by").references(() => users.id, { onDelete: "set null" }),
    cancelReason: text("cancel_reason", { enum: TRADE_CANCEL_REASON }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    acceptedAt: integer("accepted_at").notNull(),
    completedAt: integer("completed_at"),
    closedAt: integer("closed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_trades_seller").on(t.sellerId, sql`${t.createdAt} DESC`),
    index("idx_trades_buyer").on(t.buyerId, sql`${t.createdAt} DESC`),
    index("idx_trades_status_accept").on(t.status, t.acceptedAt),
  ],
);

export const reviews = sqliteTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    tradeId: text("trade_id")
      .notNull()
      .references(() => trades.id, { onDelete: "cascade" }),
    reviewerId: text("reviewer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    revieweeId: text("reviewee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    removedAt: integer("removed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    unique().on(t.tradeId, t.reviewerId),
    index("idx_reviews_reviewee")
      .on(t.revieweeId, sql`${t.createdAt} DESC`)
      .where(sql`removed_at IS NULL`),
  ],
);

export const loans = sqliteTable(
  "loans",
  {
    id: text("id").primaryKey(),
    copyId: text("copy_id")
      .notNull()
      .references(() => copies.id, { onDelete: "cascade" }),
    lenderId: text("lender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    borrowerUserId: text("borrower_user_id").references(() => users.id, { onDelete: "set null" }),
    borrowerName: text("borrower_name"),
    dueAt: integer("due_at"),
    note: text("note"),
    status: text("status", { enum: LOAN_STATUS }).notNull().default("active"),
    lentAt: integer("lent_at").notNull(),
    returnedAt: integer("returned_at"),
    lastReminderAt: integer("last_reminder_at"),
    reminderCount: integer("reminder_count").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_loans_active_copy").on(t.copyId).where(sql`status = 'active'`),
    index("idx_loans_lender").on(t.lenderId, t.status, t.dueAt),
    index("idx_loans_borrower").on(t.borrowerUserId, t.status),
    index("idx_loans_due").on(t.dueAt).where(sql`status = 'active'`),
    index("idx_loans_returned").on(t.returnedAt).where(sql`status = 'returned'`),
  ],
);

// §4.4.5 Notifications, safety, statistics and operations

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Catalogue in §13.5. */
    type: text("type").notNull(),
    /** IDs and amounts only. */
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_notifications_user").on(t.userId, sql`${t.id} DESC`),
    index("idx_notifications_user_unread").on(t.userId).where(sql`read_at IS NULL`),
    index("idx_notifications_created").on(t.createdAt),
  ],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    failureCount: integer("failure_count").notNull().default(0),
    lastSuccessAt: integer("last_success_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_push_user").on(t.userId)],
);

export const blocks = sqliteTable(
  "blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index("idx_blocks_blocked").on(t.blockedId),
  ],
);

export const reports = sqliteTable(
  "reports",
  {
    id: text("id").primaryKey(),
    reporterId: text("reporter_id").references(() => users.id, { onDelete: "set null" }),
    targetType: text("target_type", { enum: REPORT_TARGET_TYPE_STORED }).notNull(),
    targetId: text("target_id").notNull(),
    targetUserId: text("target_user_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason", { enum: REPORT_REASON_STORED }).notNull(),
    details: text("details"),
    status: text("status", { enum: REPORT_STATUS }).notNull().default("open"),
    resolution: text("resolution", { enum: REPORT_RESOLUTION }),
    resolutionNote: text("resolution_note"),
    resolvedBy: text("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: integer("resolved_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_reports_open")
      .on(t.reporterId, t.targetType, t.targetId)
      .where(sql`status = 'open'`),
    index("idx_reports_status_created").on(t.status, t.createdAt),
    index("idx_reports_target_user").on(t.targetUserId),
  ],
);

export const userStats = sqliteTable(
  "user_stats",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    eligibleWorks: integer("eligible_works").notNull().default(0),
    crestScore: real("crest_score"),
    crestTier: text("crest_tier", { enum: CREST_TIER }),
    crestPercentile: integer("crest_percentile"),
    rarestWorkIds: text("rarest_work_ids", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    ratingAvg: real("rating_avg"),
    ratingCount: integer("rating_count").notNull().default(0),
    tradesCompleted: integer("trades_completed").notNull().default(0),
    computedAt: integer("computed_at").notNull(),
  },
  (t) => [index("idx_user_stats_score").on(t.crestScore).where(sql`crest_score IS NOT NULL`)],
);

export const userActivityDays = sqliteTable(
  "user_activity_days",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] }), index("idx_activity_day").on(t.day)],
);

export const dailyCounters = sqliteTable(
  "daily_counters",
  {
    day: integer("day").notNull(),
    /** ai_requests | ai_scan | ai_tale | emails_sent | affiliate_click:<retailer> */
    key: text("key").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.key] })],
);

export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    route: text("route").notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: text("response_body").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.key] }),
    index("idx_idempotency_created").on(t.createdAt),
  ],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    /** Intentionally not a foreign key. */
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadata: text("metadata", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_audit_created").on(t.createdAt)],
);

/** Every table, for the schema-drift test and the Drizzle client. */
export const schema = {
  users,
  oauthAccounts,
  sessions,
  emailTokens,
  handleReservations,
  waitlistEntries,
  works,
  editions,
  tales,
  scans,
  scanItems,
  copies,
  savedCopies,
  copyViews,
  wantedItems,
  wantedNotifications,
  conversations,
  messages,
  offers,
  trades,
  reviews,
  loans,
  notifications,
  pushSubscriptions,
  blocks,
  reports,
  userStats,
  userActivityDays,
  dailyCounters,
  idempotencyKeys,
  auditLog,
};

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;

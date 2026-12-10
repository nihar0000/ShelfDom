-- Shelfdom initial schema (SPEC.md §4.4.1 to §4.4.5). Normative: copied verbatim from the spec.
-- Timestamps are UTC epoch milliseconds; IDs are prefixed ULIDs (§4.1).

CREATE TABLE users (
  id                   TEXT PRIMARY KEY,
  email                TEXT NOT NULL UNIQUE,
  email_verified_at    INTEGER NOT NULL,
  status               TEXT NOT NULL DEFAULT 'pending_onboarding'
                       CHECK (status IN ('pending_onboarding','active','suspended','deleted')),
  role                 TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  display_name         TEXT CHECK (display_name IS NULL OR length(display_name) BETWEEN 2 AND 40),
  handle               TEXT UNIQUE CHECK (handle IS NULL OR length(handle) BETWEEN 3 AND 20),
  handle_changed_at    INTEGER,
  bio                  TEXT CHECK (bio IS NULL OR length(bio) <= 280),
  fsa                  TEXT CHECK (fsa IS NULL OR length(fsa) = 3),
  default_radius_km    INTEGER NOT NULL DEFAULT 25 CHECK (default_radius_km IN (5,10,25,50,100)),
  profile_visibility   TEXT NOT NULL DEFAULT 'members'
                       CHECK (profile_visibility IN ('public','members','hidden')),
  shelf_public         INTEGER NOT NULL DEFAULT 0 CHECK (shelf_public IN (0,1)),
  crest_seed           INTEGER NOT NULL,
  use_google_photo     INTEGER NOT NULL DEFAULT 0 CHECK (use_google_photo IN (0,1)),
  google_photo_url     TEXT,
  plan                 TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','patron')),
  age_attested_at      INTEGER,
  terms_version        TEXT,
  privacy_version      TEXT,
  terms_accepted_at    INTEGER,
  marketing_opt_in     INTEGER NOT NULL DEFAULT 0 CHECK (marketing_opt_in IN (0,1)),
  marketing_opt_in_at  INTEGER,
  scan_notice_ack_at   INTEGER,
  notify_prefs         TEXT NOT NULL DEFAULT '{"push":{"offers":true,"messages":true,"wanted":true,"loans":true,"trades":true},"digest":false}'
                       CHECK (json_valid(notify_prefs)),
  crest_dirty          INTEGER NOT NULL DEFAULT 1 CHECK (crest_dirty IN (0,1)),
  last_active_at       INTEGER,
  last_export_at       INTEGER,
  suspended_reason     TEXT,
  deleted_at           INTEGER,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);
CREATE INDEX idx_users_status     ON users(status);
CREATE INDEX idx_users_deleted_at ON users(deleted_at) WHERE status = 'deleted';

CREATE TABLE oauth_accounts (
  provider          TEXT NOT NULL CHECK (provider IN ('google')),
  provider_user_id  TEXT NOT NULL,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at        INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_user_id)
);
CREATE INDEX idx_oauth_user ON oauth_accounts(user_id);

CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,          -- hex SHA-256 of the session token; the token itself is never stored
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  user_agent    TEXT CHECK (user_agent IS NULL OR length(user_agent) <= 120)
);
CREATE INDEX idx_sessions_user    ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE email_tokens (
  token_hash  TEXT PRIMARY KEY,            -- hex SHA-256 of the emailed token
  email       TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_email_tokens_email_created ON email_tokens(email, created_at);
CREATE INDEX idx_email_tokens_created       ON email_tokens(created_at);

CREATE TABLE handle_reservations (
  handle      TEXT PRIMARY KEY,
  released_by TEXT REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);

CREATE TABLE waitlist_entries (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  fsa         TEXT NOT NULL CHECK (length(fsa) = 3),
  consent_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE works (
  rid                 INTEGER PRIMARY KEY AUTOINCREMENT,   -- stable rowid for FTS
  id                  TEXT NOT NULL UNIQUE,
  ol_work_key         TEXT UNIQUE,                         -- e.g. /works/OL45804W
  google_volume_id    TEXT UNIQUE,
  title               TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  subtitle            TEXT,
  authors             TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(authors)),
  author_display      TEXT NOT NULL DEFAULT '',
  first_publish_year  INTEGER,
  cover_id            INTEGER,                             -- Open Library cover id
  cover_url           TEXT CHECK (cover_url IS NULL OR cover_url LIKE 'https://%'),
  description         TEXT CHECK (description IS NULL OR length(description) <= 4000),
  subjects            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(subjects)),
  readinglog_count    INTEGER,
  ratings_count       INTEGER,
  edition_count       INTEGER,
  rarity              REAL CHECK (rarity IS NULL OR (rarity > 0 AND rarity <= 1)),
  norm_title          TEXT NOT NULL,
  norm_key            TEXT NOT NULL,
  slug                TEXT NOT NULL,
  source              TEXT NOT NULL CHECK (source IN ('openlibrary','googlebooks')),
  fetched_at          INTEGER NOT NULL,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);
CREATE INDEX idx_works_norm_key   ON works(norm_key);
CREATE INDEX idx_works_norm_title ON works(norm_title);

CREATE TABLE editions (
  id              TEXT PRIMARY KEY,
  work_id         TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  isbn13          TEXT UNIQUE CHECK (isbn13 IS NULL OR length(isbn13) = 13),
  isbn10          TEXT CHECK (isbn10 IS NULL OR length(isbn10) = 10),
  ol_edition_key  TEXT UNIQUE,
  title           TEXT,
  publisher       TEXT,
  publish_date    TEXT,
  page_count      INTEGER,
  format          TEXT CHECK (format IS NULL OR format IN ('hardcover','paperback','mass_market','other')),
  cover_id        INTEGER,
  fetched_at      INTEGER NOT NULL,
  created_at      INTEGER NOT NULL
);
CREATE INDEX idx_editions_work ON editions(work_id);

CREATE TABLE tales (
  work_id       TEXT PRIMARY KEY REFERENCES works(id) ON DELETE CASCADE,
  status        TEXT NOT NULL CHECK (status IN ('generating','ready','unavailable')),
  hook          TEXT CHECK (hook IS NULL OR length(hook) <= 140),
  facts         TEXT CHECK (facts IS NULL OR json_valid(facts)),
  backstory     TEXT,
  sources       TEXT CHECK (sources IS NULL OR json_valid(sources)),
  model         TEXT,
  attempts      INTEGER NOT NULL DEFAULT 0,
  report_count  INTEGER NOT NULL DEFAULT 0,
  generated_at  INTEGER,
  retry_after   INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE scans (
  id                   TEXT PRIMARY KEY,
  owner_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shelf_label          TEXT NOT NULL CHECK (length(shelf_label) BETWEEN 1 AND 40),
  status               TEXT NOT NULL CHECK (status IN ('extracting','resolving','ready','confirmed','failed','expired')),
  image_quality        TEXT CHECK (image_quality IS NULL OR image_quality IN ('good','blurry','too_dark','no_books')),
  detected_count       INTEGER NOT NULL DEFAULT 0,
  resolved_count       INTEGER NOT NULL DEFAULT 0,
  max_row              INTEGER,
  model                TEXT,
  latency_ms           INTEGER,
  error_code           TEXT,
  counts_toward_quota  INTEGER NOT NULL DEFAULT 0 CHECK (counts_toward_quota IN (0,1)),
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);
CREATE INDEX idx_scans_owner_created  ON scans(owner_id, created_at DESC);
CREATE INDEX idx_scans_status_created ON scans(status, created_at);

CREATE TABLE scan_items (
  id               TEXT PRIMARY KEY,
  scan_id          TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  position         INTEGER NOT NULL CHECK (position BETWEEN 1 AND 80),
  raw_title        TEXT NOT NULL CHECK (length(raw_title) BETWEEN 1 AND 200),
  raw_author       TEXT CHECK (raw_author IS NULL OR length(raw_author) <= 120),
  ai_confidence    REAL NOT NULL CHECK (ai_confidence BETWEEN 0 AND 1),
  row_index        INTEGER NOT NULL CHECK (row_index >= 1),
  order_in_row     INTEGER NOT NULL CHECK (order_in_row >= 1),
  match_work_id    TEXT REFERENCES works(id),
  match_score      INTEGER CHECK (match_score IS NULL OR match_score BETWEEN 0 AND 100),
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','matched','needs_review','unmatched','added','skipped')),
  is_duplicate     INTEGER NOT NULL DEFAULT 0 CHECK (is_duplicate IN (0,1)),
  created_copy_id  TEXT REFERENCES copies(id) ON DELETE SET NULL,
  updated_at       INTEGER NOT NULL,
  UNIQUE (scan_id, position)
);

CREATE TABLE copies (
  id                   TEXT PRIMARY KEY,
  owner_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_id              TEXT NOT NULL REFERENCES works(id),
  edition_id           TEXT REFERENCES editions(id),
  owner_fsa            TEXT NOT NULL CHECK (length(owner_fsa) = 3),   -- copy of users.fsa for geo queries
  visibility           TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','open_to_offers','for_sale')),
  availability         TEXT NOT NULL DEFAULT 'available'
                       CHECK (availability IN ('available','reserved','lent','sold','traded','removed')),
  condition            TEXT CHECK (condition IS NULL OR condition IN ('new','like_new','very_good','good','acceptable')),
  asking_price_cents   INTEGER CHECK (asking_price_cents IS NULL OR asking_price_cents BETWEEN 0 AND 100000),
  seller_notes         TEXT CHECK (seller_notes IS NULL OR length(seller_notes) <= 500),
  location_hint        TEXT CHECK (location_hint IS NULL OR length(location_hint) <= 80),
  hidden_from_profile  INTEGER NOT NULL DEFAULT 0 CHECK (hidden_from_profile IN (0,1)),
  added_via            TEXT NOT NULL CHECK (added_via IN ('shelf_scan','barcode','search','trade')),
  scan_id              TEXT REFERENCES scans(id) ON DELETE SET NULL,
  listed_at            INTEGER,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  CHECK (visibility = 'private' OR condition IS NOT NULL),
  CHECK (visibility <> 'for_sale' OR asking_price_cents IS NOT NULL)
);
CREATE INDEX idx_copies_owner_created ON copies(owner_id, created_at DESC);
CREATE INDEX idx_copies_owner_work    ON copies(owner_id, work_id);
CREATE INDEX idx_copies_listing_geo   ON copies(owner_fsa, listed_at DESC)
  WHERE availability = 'available' AND visibility <> 'private';
CREATE INDEX idx_copies_listing_work  ON copies(work_id, owner_fsa)
  WHERE availability = 'available' AND visibility <> 'private';

CREATE TABLE saved_copies (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  copy_id     TEXT NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, copy_id)
);
CREATE INDEX idx_saved_copy ON saved_copies(copy_id);

CREATE TABLE copy_views (
  copy_id    TEXT NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  viewer_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        INTEGER NOT NULL,
  PRIMARY KEY (copy_id, viewer_id, day)
);
CREATE INDEX idx_copy_views_day ON copy_views(day);

CREATE TABLE wanted_items (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_id          TEXT NOT NULL REFERENCES works(id),
  max_price_cents  INTEGER CHECK (max_price_cents IS NULL OR max_price_cents BETWEEN 0 AND 100000),
  radius_km        INTEGER NOT NULL CHECK (radius_km IN (5,10,25,50,100)),
  note             TEXT CHECK (note IS NULL OR length(note) <= 200),
  alert_mode       TEXT NOT NULL DEFAULT 'instant' CHECK (alert_mode IN ('instant','in_app','digest')),
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','fulfilled','removed')),
  fulfilled_at     INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_wanted_active      ON wanted_items(user_id, work_id) WHERE status = 'active';
CREATE INDEX idx_wanted_work_active       ON wanted_items(work_id) WHERE status = 'active';
CREATE INDEX idx_wanted_user_created      ON wanted_items(user_id, created_at DESC);

CREATE TABLE wanted_notifications (
  wanted_id   TEXT NOT NULL REFERENCES wanted_items(id) ON DELETE CASCADE,
  copy_id     TEXT NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  notified    INTEGER NOT NULL CHECK (notified IN (0,1)),   -- 0 = recorded as already seen (FR-WANT-05)
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (wanted_id, copy_id)
);

CREATE TABLE conversations (
  id                    TEXT PRIMARY KEY,
  copy_id               TEXT NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  seller_id             TEXT REFERENCES users(id) ON DELETE SET NULL,
  buyer_id              TEXT REFERENCES users(id) ON DELETE SET NULL,
  last_message_at       INTEGER NOT NULL,
  last_message_preview  TEXT CHECK (last_message_preview IS NULL OR length(last_message_preview) <= 80),
  seller_last_read_id   TEXT,
  buyer_last_read_id    TEXT,
  closed_at             INTEGER,                         -- read-only from this time (FR-MSG-02)
  created_at            INTEGER NOT NULL,
  UNIQUE (copy_id, buyer_id)
);
CREATE INDEX idx_conv_seller ON conversations(seller_id, last_message_at DESC);
CREATE INDEX idx_conv_buyer  ON conversations(buyer_id, last_message_at DESC);

CREATE TABLE messages (
  id               TEXT PRIMARY KEY,                    -- ULID: ordering key
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        TEXT REFERENCES users(id) ON DELETE SET NULL,   -- NULL for system messages
  kind             TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','system')),
  body             TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  client_id        TEXT,
  system_event     TEXT,
  created_at       INTEGER NOT NULL,
  UNIQUE (conversation_id, sender_id, client_id)
);
CREATE INDEX idx_messages_conv ON messages(conversation_id, id);

CREATE TABLE offers (
  id               TEXT PRIMARY KEY,
  negotiation_id   TEXT NOT NULL,                       -- id of the round-1 offer
  copy_id          TEXT NOT NULL REFERENCES copies(id),
  buyer_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
  seller_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  proposer_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  recipient_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  round            INTEGER NOT NULL CHECK (round BETWEEN 1 AND 4),
  kind             TEXT NOT NULL CHECK (kind IN ('cash','swap')),
  amount_cents     INTEGER CHECK (amount_cents IS NULL OR amount_cents BETWEEN 100 AND 100000),
  swap_copy_id     TEXT REFERENCES copies(id),
  message          TEXT CHECK (message IS NULL OR length(message) <= 500),
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','accepted','declined','countered','withdrawn','expired','superseded')),
  decline_reason   TEXT CHECK (decline_reason IS NULL OR decline_reason IN ('too_low','not_selling','unavailable','other')),
  conversation_id  TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  expires_at       INTEGER NOT NULL,
  responded_at     INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  CHECK (kind = 'swap' OR amount_cents IS NOT NULL)
);
CREATE UNIQUE INDEX uq_offers_pending_per_buyer ON offers(copy_id, buyer_id) WHERE status = 'pending';
CREATE INDEX idx_offers_copy_status      ON offers(copy_id, status);
CREATE INDEX idx_offers_swap_copy        ON offers(swap_copy_id) WHERE status = 'pending';
CREATE INDEX idx_offers_buyer            ON offers(buyer_id, created_at DESC);
CREATE INDEX idx_offers_seller           ON offers(seller_id, created_at DESC);
CREATE INDEX idx_offers_recipient_open   ON offers(recipient_id) WHERE status = 'pending';
CREATE INDEX idx_offers_expiry           ON offers(expires_at) WHERE status = 'pending';
CREATE INDEX idx_offers_negotiation      ON offers(negotiation_id, round);

CREATE TABLE trades (
  id                   TEXT PRIMARY KEY,
  offer_id             TEXT NOT NULL UNIQUE REFERENCES offers(id),
  copy_id              TEXT NOT NULL REFERENCES copies(id),
  swap_copy_id         TEXT REFERENCES copies(id),
  seller_id            TEXT REFERENCES users(id) ON DELETE SET NULL,
  buyer_id             TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind                 TEXT NOT NULL CHECK (kind IN ('cash','swap')),
  amount_cents         INTEGER,
  status               TEXT NOT NULL DEFAULT 'arranging'
                       CHECK (status IN ('arranging','completed','cancelled','unconfirmed')),
  seller_confirmed_at  INTEGER,
  buyer_confirmed_at   INTEGER,
  seller_add_to_shelf  INTEGER NOT NULL DEFAULT 1 CHECK (seller_add_to_shelf IN (0,1)),
  buyer_add_to_shelf   INTEGER NOT NULL DEFAULT 1 CHECK (buyer_add_to_shelf IN (0,1)),
  reminder_count       INTEGER NOT NULL DEFAULT 0,
  cancelled_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason        TEXT CHECK (cancel_reason IS NULL OR cancel_reason IN ('no_show','changed_mind','item_issue','other')),
  conversation_id      TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  accepted_at          INTEGER NOT NULL,
  completed_at         INTEGER,
  closed_at            INTEGER,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);
CREATE INDEX idx_trades_seller        ON trades(seller_id, created_at DESC);
CREATE INDEX idx_trades_buyer         ON trades(buyer_id, created_at DESC);
CREATE INDEX idx_trades_status_accept ON trades(status, accepted_at);

CREATE TABLE reviews (
  id           TEXT PRIMARY KEY,
  trade_id     TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  reviewer_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment      TEXT CHECK (comment IS NULL OR length(comment) <= 500),
  removed_at   INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  UNIQUE (trade_id, reviewer_id)
);
CREATE INDEX idx_reviews_reviewee ON reviews(reviewee_id, created_at DESC) WHERE removed_at IS NULL;

CREATE TABLE loans (
  id                TEXT PRIMARY KEY,
  copy_id           TEXT NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  lender_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  borrower_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  borrower_name     TEXT CHECK (borrower_name IS NULL OR length(borrower_name) BETWEEN 1 AND 40),
  due_at            INTEGER,
  note              TEXT CHECK (note IS NULL OR length(note) <= 280),
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','returned')),
  lent_at           INTEGER NOT NULL,
  returned_at       INTEGER,
  last_reminder_at  INTEGER,
  reminder_count    INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_loans_active_copy ON loans(copy_id) WHERE status = 'active';
CREATE INDEX idx_loans_lender            ON loans(lender_id, status, due_at);
CREATE INDEX idx_loans_borrower          ON loans(borrower_user_id, status);
CREATE INDEX idx_loans_due               ON loans(due_at) WHERE status = 'active';
CREATE INDEX idx_loans_returned          ON loans(returned_at) WHERE status = 'returned';

CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,                              -- catalogue in §13.5
  data        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),   -- ids and amounts only
  read_at     INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_notifications_user        ON notifications(user_id, id DESC);
CREATE INDEX idx_notifications_user_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_created     ON notifications(created_at);

CREATE TABLE push_subscriptions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint         TEXT NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%'),
  p256dh           TEXT NOT NULL,
  auth             TEXT NOT NULL,
  user_agent       TEXT CHECK (user_agent IS NULL OR length(user_agent) <= 120),
  failure_count    INTEGER NOT NULL DEFAULT 0,
  last_success_at  INTEGER,
  created_at       INTEGER NOT NULL
);
CREATE INDEX idx_push_user ON push_subscriptions(user_id);

CREATE TABLE blocks (
  blocker_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX idx_blocks_blocked ON blocks(blocked_id);

CREATE TABLE reports (
  id               TEXT PRIMARY KEY,
  reporter_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type      TEXT NOT NULL CHECK (target_type IN ('user','copy','message','review')),
  target_id        TEXT NOT NULL,
  target_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason           TEXT NOT NULL CHECK (reason IN ('spam','scam_or_fraud','harassment','prohibited_item','counterfeit','underage','offensive','other')),
  details          TEXT CHECK (details IS NULL OR length(details) <= 1000),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  resolution       TEXT CHECK (resolution IS NULL OR resolution IN ('dismissed','content_removed','user_warned','user_suspended')),
  resolution_note  TEXT CHECK (resolution_note IS NULL OR length(resolution_note) <= 500),
  resolved_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at      INTEGER,
  created_at       INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_reports_open        ON reports(reporter_id, target_type, target_id) WHERE status = 'open';
CREATE INDEX idx_reports_status_created    ON reports(status, created_at);
CREATE INDEX idx_reports_target_user       ON reports(target_user_id);

CREATE TABLE user_stats (
  user_id           TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  eligible_works    INTEGER NOT NULL DEFAULT 0,
  crest_score       REAL,
  crest_tier        TEXT CHECK (crest_tier IS NULL OR crest_tier IN ('squire','knight','baron','duke','sovereign')),
  crest_percentile  INTEGER CHECK (crest_percentile IS NULL OR crest_percentile BETWEEN 0 AND 100),
  rarest_work_ids   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(rarest_work_ids)),
  rating_avg        REAL,
  rating_count      INTEGER NOT NULL DEFAULT 0,
  trades_completed  INTEGER NOT NULL DEFAULT 0,
  computed_at       INTEGER NOT NULL
);
CREATE INDEX idx_user_stats_score ON user_stats(crest_score) WHERE crest_score IS NOT NULL;

CREATE TABLE user_activity_days (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX idx_activity_day ON user_activity_days(day);

CREATE TABLE daily_counters (
  day    INTEGER NOT NULL,
  key    TEXT NOT NULL,     -- ai_requests | ai_scan | ai_tale | emails_sent | affiliate_click:<retailer>
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
);

CREATE TABLE idempotency_keys (
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key              TEXT NOT NULL,
  route            TEXT NOT NULL,
  response_status  INTEGER NOT NULL,
  response_body    TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE INDEX idx_idempotency_created ON idempotency_keys(created_at);

CREATE TABLE audit_log (
  id           TEXT PRIMARY KEY,
  actor_id     TEXT,                       -- intentionally not a foreign key
  action       TEXT NOT NULL,              -- e.g. report.resolve, user.suspend, conversation.view
  target_type  TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  metadata     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata)),
  created_at   INTEGER NOT NULL
);
CREATE INDEX idx_audit_created ON audit_log(created_at);

-- System user that receives rows which must outlive a purged member (§6.11).
INSERT INTO users (id, email, email_verified_at, status, role, display_name, crest_seed, created_at, updated_at)
VALUES ('usr_deleted', 'deleted@shelfdom.invalid', 0, 'deleted', 'member', 'Former member', 0, 0, 0);

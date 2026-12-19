-- SPEC.md 1.0.8 (§4.4, FR-SAFE-01, FR-TALE-03): reports may target a Tale, with
-- the Tale-only reasons 'inaccurate' and 'spoiler'. SQLite can't alter a CHECK
-- constraint, so the table is rebuilt with its rows and indexes. No table
-- references reports, so the rebuild doesn't touch other data.
PRAGMA defer_foreign_keys = true;

CREATE TABLE reports_new (
  id               TEXT PRIMARY KEY,
  reporter_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type      TEXT NOT NULL CHECK (target_type IN ('user','copy','message','review','tale')),
  target_id        TEXT NOT NULL,
  target_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason           TEXT NOT NULL CHECK (reason IN ('spam','scam_or_fraud','harassment','prohibited_item','counterfeit','underage','offensive','other','inaccurate','spoiler')),
  details          TEXT CHECK (details IS NULL OR length(details) <= 1000),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  resolution       TEXT CHECK (resolution IS NULL OR resolution IN ('dismissed','content_removed','user_warned','user_suspended')),
  resolution_note  TEXT CHECK (resolution_note IS NULL OR length(resolution_note) <= 500),
  resolved_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at      INTEGER,
  created_at       INTEGER NOT NULL
);
INSERT INTO reports_new (id, reporter_id, target_type, target_id, target_user_id, reason, details,
  status, resolution, resolution_note, resolved_by, resolved_at, created_at)
SELECT id, reporter_id, target_type, target_id, target_user_id, reason, details,
  status, resolution, resolution_note, resolved_by, resolved_at, created_at
FROM reports;
DROP TABLE reports;
ALTER TABLE reports_new RENAME TO reports;

CREATE UNIQUE INDEX uq_reports_open        ON reports(reporter_id, target_type, target_id) WHERE status = 'open';
CREATE INDEX idx_reports_status_created    ON reports(status, created_at);
CREATE INDEX idx_reports_target_user       ON reports(target_user_id);

-- Weekly product-goal metrics (SPEC.md §1.2, §7.5). Read-only: run against production:
--   pnpm exec wrangler d1 execute shelfdom-db --remote --env production --file scripts/goal-metrics.sql
-- Each statement returns one row: the metric, its value and its target.
-- Members are counted from onboarding (terms_accepted_at). Timestamps are Unix milliseconds.
-- The window is the 90 days before now: for the launch report, replace the window start
-- below (`unixepoch('now') * 1000 - 90 * 86400000`) with the launch time in milliseconds.
-- G-6 (monthly spend) comes from the Cloudflare and Google billing pages, and G-7 (mobile
-- p75 LCP) from Cloudflare Web Analytics: neither is in the database.
-- Admin accounts and deleted members are excluded throughout.

-- G-1 Fill shelves fast: median copies per member at the end of their first session.
-- "First session" is approximated as the first 24 hours after onboarding.
WITH params AS (SELECT unixepoch('now') * 1000 - 90 * 86400000 AS start_ms),
first_day AS (
  SELECT u.id,
         (SELECT count(*) FROM copies c
           WHERE c.owner_id = u.id AND c.created_at < u.terms_accepted_at + 86400000) AS n
  FROM users u, params w
  WHERE u.terms_accepted_at >= w.start_ms AND u.role = 'member' AND u.status <> 'deleted'
),
ordered AS (SELECT n, row_number() OVER (ORDER BY n) AS i, count(*) OVER () AS total FROM first_day)
SELECT 'G-1 median copies after first session' AS metric,
       avg(n) AS value,
       '>= 25' AS target,
       max(total) AS members
FROM ordered
WHERE i IN ((total + 1) / 2, (total + 2) / 2);

-- G-2 Liquidity: share of listings (listed at least 14 days ago) that received an offer
-- or a conversation within 14 days of listing.
WITH params AS (SELECT unixepoch('now') * 1000 - 90 * 86400000 AS start_ms),
listings AS (
  SELECT c.id, c.listed_at
  FROM copies c JOIN users u ON u.id = c.owner_id, params w
  WHERE c.listed_at >= w.start_ms
    AND c.listed_at <= unixepoch('now') * 1000 - 14 * 86400000
    AND u.role = 'member'
)
SELECT 'G-2 listings with interest within 14 days' AS metric,
       round(100.0 * sum(
         EXISTS (SELECT 1 FROM offers o WHERE o.copy_id = l.id AND o.created_at < l.listed_at + 14 * 86400000)
         OR EXISTS (SELECT 1 FROM conversations v WHERE v.copy_id = l.id AND v.created_at < l.listed_at + 14 * 86400000)
       ) / nullif(count(*), 0), 1) || '%' AS value,
       '>= 30%' AS target,
       count(*) AS listings
FROM listings l;

-- G-3 Activate latent supply: share of members (onboarded at least 30 days ago) with a
-- listing within 30 days of onboarding. A copy that was listed and later sold or made
-- private still counts: listed_at is kept.
WITH params AS (SELECT unixepoch('now') * 1000 - 90 * 86400000 AS start_ms),
cohort AS (
  SELECT u.id, u.terms_accepted_at AS onboarded_at
  FROM users u, params w
  WHERE u.terms_accepted_at >= w.start_ms
    AND u.terms_accepted_at <= unixepoch('now') * 1000 - 30 * 86400000
    AND u.role = 'member' AND u.status <> 'deleted'
)
SELECT 'G-3 members listing within 30 days' AS metric,
       round(100.0 * sum(EXISTS (
         SELECT 1 FROM copies c
         WHERE c.owner_id = m.id AND c.listed_at IS NOT NULL
           AND c.listed_at < m.onboarded_at + 30 * 86400000
       )) / nullif(count(*), 0), 1) || '%' AS value,
       '>= 35%' AS target,
       count(*) AS members
FROM cohort m;

-- G-4 Retention: share of members (onboarded at least 28 days ago) active on any day of
-- their 4th week (days 21 to 27 after onboarding: user_activity_days holds UTC day numbers).
WITH params AS (SELECT unixepoch('now') * 1000 - 90 * 86400000 AS start_ms),
cohort AS (
  SELECT u.id, u.terms_accepted_at / 86400000 AS onboarded_day
  FROM users u, params w
  WHERE u.terms_accepted_at >= w.start_ms
    AND u.terms_accepted_at <= unixepoch('now') * 1000 - 28 * 86400000
    AND u.role = 'member' AND u.status <> 'deleted'
)
SELECT 'G-4 members active in week 4' AS metric,
       round(100.0 * sum(EXISTS (
         SELECT 1 FROM user_activity_days a
         WHERE a.user_id = m.id AND a.day BETWEEN m.onboarded_day + 21 AND m.onboarded_day + 27
       )) / nullif(count(*), 0), 1) || '%' AS value,
       '>= 25%' AS target,
       count(*) AS members
FROM cohort m;

-- G-5 Trust: share of completed trades whose buyer or seller was reported by the other
-- party, about the traded copy or the other member, from acceptance onward.
WITH params AS (SELECT unixepoch('now') * 1000 - 90 * 86400000 AS start_ms),
done AS (
  SELECT t.* FROM trades t, params w
  WHERE t.status = 'completed' AND t.completed_at >= w.start_ms
)
SELECT 'G-5 completed trades with a report' AS metric,
       round(100.0 * sum(EXISTS (
         SELECT 1 FROM reports r
         WHERE r.created_at >= d.accepted_at
           AND r.reporter_id IN (d.buyer_id, d.seller_id)
           AND (
             (r.target_type = 'copy' AND r.target_id IN (d.copy_id, d.swap_copy_id))
             OR (r.target_user_id IN (d.buyer_id, d.seller_id) AND r.target_user_id <> r.reporter_id)
           )
       )) / nullif(count(*), 0), 2) || '%' AS value,
       '< 1%' AS target,
       count(*) AS trades
FROM done d;

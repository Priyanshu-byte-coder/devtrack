-- Per-user iCalendar feed secret (hashed). The feed route looks the user up
-- by this hash, so a database leak does not yield usable feed URLs, and
-- revoking (setting NULL) takes effect immediately.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS calendar_feed_secret_hash text UNIQUE;

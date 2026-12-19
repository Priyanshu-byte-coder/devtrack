-- Incremental GitHub sync checkpoints (issue #4008).
-- One row per user/repository pair: where the last sync stopped, so the
-- next sync fetches only what is new instead of the full history.
CREATE TABLE IF NOT EXISTS github_sync_checkpoints (
  user_id        text not null references users(id) on delete cascade,
  owner          text not null,
  repo           text not null,
  cursor         text,
  etag           text,
  last_synced_at timestamptz,
  primary key (user_id, owner, repo)
);

ALTER TABLE github_sync_checkpoints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE github_sync_checkpoints FROM anon, authenticated;
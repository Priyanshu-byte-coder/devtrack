-- Incremental GitHub GraphQL sync checkpoints and idempotent commit storage.
-- Additive only, idempotent, RLS enabled with browser roles revoked
-- (server-side access through the service role only).

CREATE TABLE IF NOT EXISTS github_sync_checkpoints (
  id                   text primary key default gen_random_uuid()::text,
  user_id              text not null references users(id) on delete cascade,
  github_account_id    text not null,
  repo_full_name       text not null,
  resource_type        text not null default 'commits'
    check (resource_type in ('commits', 'pull_requests', 'events', 'repositories')),
  cursor               text,
  since_timestamp      timestamptz,
  etag                 text,
  last_modified        text,
  status               text not null default 'idle'
    check (status in ('idle', 'syncing', 'completed', 'rate_limited', 'error')),
  items_synced         integer not null default 0 check (items_synced >= 0),
  retry_count          integer not null default 0 check (retry_count >= 0),
  next_retry_at        timestamptz,
  last_error           text,
  last_error_code      text,
  rate_limit_remaining integer,
  rate_limit_reset_at  timestamptz,
  lease_token          uuid,
  lease_until          timestamptz,
  last_synced_at       timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, github_account_id, repo_full_name, resource_type)
);

CREATE INDEX IF NOT EXISTS github_sync_checkpoints_user_updated_idx
  ON github_sync_checkpoints(user_id, updated_at desc);

CREATE INDEX IF NOT EXISTS github_sync_checkpoints_user_status_idx
  ON github_sync_checkpoints(user_id, status);

CREATE INDEX IF NOT EXISTS github_sync_checkpoints_next_retry_idx
  ON github_sync_checkpoints(next_retry_at)
  WHERE next_retry_at IS NOT NULL;

ALTER TABLE github_sync_checkpoints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE github_sync_checkpoints FROM anon, authenticated;
GRANT ALL ON TABLE github_sync_checkpoints TO service_role;

CREATE TABLE IF NOT EXISTS github_synced_commits (
  id                text primary key default gen_random_uuid()::text,
  user_id           text not null references users(id) on delete cascade,
  github_account_id text not null,
  repo_full_name    text not null,
  commit_sha        text not null,
  authored_at       timestamptz not null,
  message_headline  text not null default '',
  html_url          text not null default '',
  repo_url          text not null default '',
  repo_description  text,
  created_at        timestamptz not null default now(),
  unique (user_id, github_account_id, repo_full_name, commit_sha)
);

CREATE INDEX IF NOT EXISTS github_synced_commits_user_authored_idx
  ON github_synced_commits(user_id, authored_at desc);

CREATE INDEX IF NOT EXISTS github_synced_commits_user_repo_authored_idx
  ON github_synced_commits(user_id, repo_full_name, authored_at desc);

ALTER TABLE github_synced_commits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE github_synced_commits FROM anon, authenticated;
GRANT ALL ON TABLE github_synced_commits TO service_role;

CREATE OR REPLACE FUNCTION acquire_github_sync_lease(
  p_user_id text,
  p_github_account_id text,
  p_repo_full_name text,
  p_resource_type text,
  p_lease_token uuid,
  p_lease_seconds integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cp github_sync_checkpoints%ROWTYPE;
BEGIN
  INSERT INTO github_sync_checkpoints (
    user_id,
    github_account_id,
    repo_full_name,
    resource_type
  )
  VALUES (
    p_user_id,
    p_github_account_id,
    p_repo_full_name,
    p_resource_type
  )
  ON CONFLICT (user_id, github_account_id, repo_full_name, resource_type)
  DO NOTHING;

  SELECT * INTO cp
  FROM github_sync_checkpoints
  WHERE user_id = p_user_id
    AND github_account_id = p_github_account_id
    AND repo_full_name = p_repo_full_name
    AND resource_type = p_resource_type
  FOR UPDATE;

  IF cp.status = 'syncing'
     AND cp.lease_until IS NOT NULL
     AND cp.lease_until > now() THEN
    RETURN jsonb_build_object(
      'acquired', false,
      'checkpoint', to_jsonb(cp)
    );
  END IF;

  UPDATE github_sync_checkpoints
  SET status = 'syncing',
      lease_token = p_lease_token,
      lease_until = now() + make_interval(secs => greatest(1, p_lease_seconds)),
      updated_at = now()
  WHERE id = cp.id
  RETURNING * INTO cp;

  RETURN jsonb_build_object(
    'acquired', true,
    'checkpoint', to_jsonb(cp)
  );
END;
$$;

REVOKE ALL ON FUNCTION acquire_github_sync_lease(text, text, text, text, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION acquire_github_sync_lease(text, text, text, text, uuid, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION commit_github_sync_page(
  p_user_id text,
  p_github_account_id text,
  p_repo_full_name text,
  p_resource_type text,
  p_lease_token uuid,
  p_commits jsonb,
  p_cursor text,
  p_since_timestamp timestamptz DEFAULT NULL,
  p_rate_limit_remaining integer DEFAULT NULL,
  p_rate_limit_reset_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cp github_sync_checkpoints%ROWTYPE;
  v_inserted integer := 0;
BEGIN
  SELECT * INTO cp
  FROM github_sync_checkpoints
  WHERE user_id = p_user_id
    AND github_account_id = p_github_account_id
    AND repo_full_name = p_repo_full_name
    AND resource_type = p_resource_type
  FOR UPDATE;

  IF NOT FOUND OR cp.lease_token IS DISTINCT FROM p_lease_token THEN
    RETURN jsonb_build_object(
      'committed', false,
      'reason', 'lease_mismatch'
    );
  END IF;

  WITH inserted AS (
    INSERT INTO github_synced_commits (
      user_id,
      github_account_id,
      repo_full_name,
      commit_sha,
      authored_at,
      message_headline,
      html_url,
      repo_url,
      repo_description
    )
    SELECT
      p_user_id,
      p_github_account_id,
      p_repo_full_name,
      item->>'sha',
      (item->>'authored_at')::timestamptz,
      coalesce(item->>'message_headline', ''),
      coalesce(item->>'html_url', ''),
      coalesce(item->>'repo_url', ''),
      item->>'repo_description'
    FROM jsonb_array_elements(coalesce(p_commits, '[]'::jsonb)) AS item
    ON CONFLICT (user_id, github_account_id, repo_full_name, commit_sha)
    DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_inserted FROM inserted;

  UPDATE github_sync_checkpoints
  SET cursor = p_cursor,
      since_timestamp = coalesce(p_since_timestamp, since_timestamp),
      items_synced = items_synced + v_inserted,
      rate_limit_remaining = coalesce(p_rate_limit_remaining, rate_limit_remaining),
      rate_limit_reset_at = coalesce(p_rate_limit_reset_at, rate_limit_reset_at),
      updated_at = now()
  WHERE id = cp.id
  RETURNING * INTO cp;

  RETURN jsonb_build_object(
    'committed', true,
    'inserted', v_inserted,
    'checkpoint', to_jsonb(cp)
  );
END;
$$;

REVOKE ALL ON FUNCTION commit_github_sync_page(text, text, text, text, uuid, jsonb, text, timestamptz, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION commit_github_sync_page(text, text, text, text, uuid, jsonb, text, timestamptz, integer, timestamptz)
  TO service_role;

CREATE OR REPLACE FUNCTION release_github_sync_lease(
  p_user_id text,
  p_github_account_id text,
  p_repo_full_name text,
  p_resource_type text,
  p_lease_token uuid,
  p_status text,
  p_cursor text DEFAULT NULL,
  p_clear_cursor boolean DEFAULT false,
  p_since_timestamp timestamptz DEFAULT NULL,
  p_etag text DEFAULT NULL,
  p_last_modified text DEFAULT NULL,
  p_retry_count integer DEFAULT 0,
  p_next_retry_at timestamptz DEFAULT NULL,
  p_last_error text DEFAULT NULL,
  p_last_error_code text DEFAULT NULL,
  p_rate_limit_remaining integer DEFAULT NULL,
  p_rate_limit_reset_at timestamptz DEFAULT NULL,
  p_last_synced_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cp github_sync_checkpoints%ROWTYPE;
BEGIN
  SELECT * INTO cp
  FROM github_sync_checkpoints
  WHERE user_id = p_user_id
    AND github_account_id = p_github_account_id
    AND repo_full_name = p_repo_full_name
    AND resource_type = p_resource_type
  FOR UPDATE;

  IF NOT FOUND OR cp.lease_token IS DISTINCT FROM p_lease_token THEN
    RETURN jsonb_build_object('released', false);
  END IF;

  UPDATE github_sync_checkpoints
  SET status = p_status,
      cursor = CASE WHEN p_clear_cursor THEN NULL ELSE coalesce(p_cursor, cursor) END,
      since_timestamp = coalesce(p_since_timestamp, since_timestamp),
      etag = coalesce(p_etag, etag),
      last_modified = coalesce(p_last_modified, last_modified),
      retry_count = greatest(0, coalesce(p_retry_count, 0)),
      next_retry_at = p_next_retry_at,
      last_error = p_last_error,
      last_error_code = p_last_error_code,
      rate_limit_remaining = coalesce(p_rate_limit_remaining, rate_limit_remaining),
      rate_limit_reset_at = coalesce(p_rate_limit_reset_at, rate_limit_reset_at),
      last_synced_at = coalesce(p_last_synced_at, last_synced_at),
      lease_token = NULL,
      lease_until = NULL,
      updated_at = now()
  WHERE id = cp.id
  RETURNING * INTO cp;

  RETURN jsonb_build_object(
    'released', true,
    'checkpoint', to_jsonb(cp)
  );
END;
$$;

REVOKE ALL ON FUNCTION release_github_sync_lease(text, text, text, text, uuid, text, text, boolean, timestamptz, text, text, integer, timestamptz, text, text, integer, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION release_github_sync_lease(text, text, text, text, uuid, text, text, boolean, timestamptz, text, text, integer, timestamptz, text, text, integer, timestamptz, timestamptz)
  TO service_role;

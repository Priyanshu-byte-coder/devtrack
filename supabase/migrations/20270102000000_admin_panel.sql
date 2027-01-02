-- The admin panel (/admin): hiding a player from the leaderboard, a log of
-- every admin action, and the queries behind its pages.
--
-- Additive and safe to run more than once. Code deployed before this
-- migration keeps working. Only the service role can use any of it, and no
-- function returns emails, tokens, webhook addresses or IP addresses.

-- Players an admin took off the leaderboard. was_opted_in is what the player
-- had chosen, so restoring them gives that back.
CREATE TABLE IF NOT EXISTS leaderboard_blocks (
  user_id       text primary key references users(id) on delete cascade,
  reason        text not null check (char_length(reason) between 5 and 500),
  blocked_by    text not null,
  was_opted_in  boolean not null,
  created_at    timestamptz not null default now()
);

-- Append-only. No foreign key to users: the record of what an admin did
-- outlives the account it was done to.
CREATE TABLE IF NOT EXISTS admin_actions (
  id            text primary key default gen_random_uuid()::text,
  actor_id      text not null,
  actor_login   text not null,
  action        text not null check (action in ('hide', 'restore', 'export')),
  target_id     text,
  target_login  text,
  reason        text check (char_length(reason) <= 500),
  created_at    timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS admin_actions_recent ON admin_actions(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_actions_target ON admin_actions(target_id, created_at DESC);

ALTER TABLE leaderboard_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE leaderboard_blocks FROM anon, authenticated;
GRANT ALL ON TABLE leaderboard_blocks TO service_role;

ALTER TABLE admin_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_actions FROM anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE admin_actions TO service_role;

-- A hidden player stays off every board whatever writes to users: each board
-- already reads only players with leaderboard_opt_in.
CREATE OR REPLACE FUNCTION keep_blocked_players_off_boards()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.leaderboard_opt_in
    AND EXISTS (SELECT 1 FROM leaderboard_blocks WHERE user_id = NEW.id) THEN
    NEW.leaderboard_opt_in := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS keep_blocked_players_off_boards ON users;
CREATE TRIGGER keep_blocked_players_off_boards
  BEFORE UPDATE OF leaderboard_opt_in ON users
  FOR EACH ROW EXECUTE FUNCTION keep_blocked_players_off_boards();

-- Why a player's numbers deserve a look. A flag is a hint, never a verdict.
-- On 2 January 2027 these limits picked out 3 of the 623 listed players.
CREATE OR REPLACE FUNCTION admin_player_flags(
  p_commits integer, p_prs integer, p_reviews integer, p_active_days integer
) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN p_commits > 100 * greatest(p_active_days, 1) THEN 'commit_rate' END,
    CASE WHEN p_prs > 20 * greatest(p_active_days, 1) THEN 'pr_rate' END,
    CASE WHEN p_commits > 1000 AND p_reviews = 0 AND p_active_days < 10 THEN 'burst' END
  ], NULL);
$$;

-- One row per player with what the panel shows. Stats are the newest saved
-- standing of the all-time board; a player never ranked has none.
CREATE OR REPLACE FUNCTION admin_player_rows()
RETURNS TABLE (
  id text, github_id text, login text, joined_at timestamptz, country text,
  is_sponsor boolean, has_email boolean, is_public boolean, status text,
  rank integer, score integer, tier text, streak integer, commits integer,
  prs integer, reviews integer, active_days integer, repos integer,
  stats_on date, level integer, xp bigint, commits_per_day integer, flags text[]
) LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT u.id, u.github_id, u.github_login, u.created_at, u.country,
    coalesce(u.is_sponsor, false), u.email IS NOT NULL, coalesce(u.is_public, false),
    CASE WHEN b.user_id IS NOT NULL THEN 'hidden'
      WHEN u.is_public AND u.leaderboard_opt_in THEN 'listed'
      ELSE 'opted_out' END,
    CASE WHEN b.user_id IS NULL AND u.is_public AND u.leaderboard_opt_in THEN s.rank END,
    s.score_v2, s.tier, s.streak, s.commits, s.prs, s.reviews, s.active_days, s.repos,
    s.captured_on, p.level, p.xp,
    (s.commits / greatest(s.active_days, 1))::integer,
    coalesce(admin_player_flags(s.commits, s.prs, s.reviews, s.active_days), '{}')
  FROM users u
  LEFT JOIN leaderboard_blocks b ON b.user_id = u.id
  LEFT JOIN user_progress p ON p.user_id = u.id
  LEFT JOIN LATERAL (
    SELECT * FROM leaderboard_snapshots ls
    WHERE ls.user_id = u.id AND ls.period = 'all'
    ORDER BY ls.captured_on DESC LIMIT 1
  ) s ON true;
$$;

-- The Players table: filters, sorting and paging. Every key of p is optional.
CREATE OR REPLACE FUNCTION admin_list_players(p jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH matching AS (
    SELECT r.*,
      CASE p->>'sort'
        WHEN 'joined' THEN extract(epoch FROM r.joined_at)
        WHEN 'score' THEN r.score
        WHEN 'streak' THEN r.streak
        WHEN 'commits' THEN r.commits
        WHEN 'prs' THEN r.prs
        WHEN 'rate' THEN r.commits_per_day
        WHEN 'rank' THEN r.rank
      END AS sort_number,
      CASE WHEN p->>'sort' = 'login' THEN lower(r.login) END AS sort_text
    FROM admin_player_rows() r
    WHERE (p->>'q' IS NULL OR position(lower(p->>'q') IN lower(r.login)) > 0)
      AND (p->'tiers' IS NULL OR p->'tiers' ? r.tier)
      AND (p->>'status' IS NULL OR r.status = p->>'status')
      AND (p->>'country' IS NULL OR r.country = p->>'country')
      AND (p->>'joined_from' IS NULL OR r.joined_at >= (p->>'joined_from')::timestamptz)
      AND (p->>'joined_to' IS NULL OR r.joined_at < (p->>'joined_to')::date + 1)
      AND (p->>'score_min' IS NULL OR r.score >= (p->>'score_min')::integer)
      AND (p->>'score_max' IS NULL OR r.score <= (p->>'score_max')::integer)
      AND (p->>'commits_min' IS NULL OR r.commits >= (p->>'commits_min')::integer)
      AND (p->>'commits_max' IS NULL OR r.commits <= (p->>'commits_max')::integer)
      AND (p->>'streak_min' IS NULL OR r.streak >= (p->>'streak_min')::integer)
      AND (p->>'streak_max' IS NULL OR r.streak <= (p->>'streak_max')::integer)
      AND (p->>'rank_max' IS NULL OR r.rank <= (p->>'rank_max')::integer)
      AND (NOT coalesce((p->>'flagged')::boolean, false) OR cardinality(r.flags) > 0)
      AND (NOT coalesce((p->>'sponsor')::boolean, false) OR r.is_sponsor)
  ), page AS (
    SELECT row_number() OVER (ORDER BY
        CASE WHEN p->>'dir' = 'asc' THEN sort_number END ASC NULLS LAST,
        CASE WHEN p->>'dir' IS DISTINCT FROM 'asc' THEN sort_number END DESC NULLS LAST,
        CASE WHEN p->>'dir' = 'asc' THEN sort_text END ASC NULLS LAST,
        CASE WHEN p->>'dir' IS DISTINCT FROM 'asc' THEN sort_text END DESC NULLS LAST,
        joined_at DESC, id
      ) AS position, matching.*
    FROM matching
    ORDER BY 1
    LIMIT least(greatest(coalesce((p->>'limit')::integer, 50), 1), 5000)
    OFFSET greatest(coalesce((p->>'offset')::integer, 0), 0)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM matching),
    'rows', coalesce((
      SELECT jsonb_agg(to_jsonb(page) - 'position' - 'sort_number' - 'sort_text' ORDER BY position)
      FROM page), '[]'),
    'countries', coalesce((
      SELECT jsonb_agg(DISTINCT u.country) FROM users u WHERE u.country IS NOT NULL), '[]')
  );
$$;

-- One player, with their rank over the last 90 days and what admins did.
CREATE OR REPLACE FUNCTION admin_get_player(p_user_id text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT to_jsonb(r) || jsonb_build_object(
    'block', (SELECT jsonb_build_object('reason', b.reason, 'created_at', b.created_at,
        'was_opted_in', b.was_opted_in)
      FROM leaderboard_blocks b WHERE b.user_id = r.id),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'day', s.captured_on, 'rank', s.rank, 'score', s.score_v2, 'commits', s.commits)
        ORDER BY s.captured_on)
      FROM leaderboard_snapshots s
      WHERE s.user_id = r.id AND s.period = 'all' AND s.captured_on > current_date - 90), '[]'),
    'actions', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
      FROM admin_actions a WHERE a.target_id = r.id), '[]'))
  FROM admin_player_rows() r WHERE r.id = p_user_id;
$$;

-- Totals, sign-ups per day for 30 days (UTC), and tiers of listed players.
CREATE OR REPLACE FUNCTION admin_overview()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH r AS MATERIALIZED (SELECT * FROM admin_player_rows())
  SELECT jsonb_build_object(
    'players', (SELECT count(*) FROM r),
    'new_7', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '7 days'),
    'new_30', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '30 days'),
    'listed', (SELECT count(*) FROM r WHERE status = 'listed'),
    'hidden', (SELECT count(*) FROM r WHERE status = 'hidden'),
    'flagged', (SELECT count(*) FROM r WHERE status = 'listed' AND cardinality(flags) > 0),
    'tiers', coalesce((SELECT jsonb_object_agg(tier, n) FROM (
      SELECT tier, count(*) AS n FROM r WHERE status = 'listed' AND tier IS NOT NULL GROUP BY tier) t), '{}'),
    'signups', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'count', (
        SELECT count(*) FROM r WHERE (r.joined_at AT TIME ZONE 'UTC')::date = d.day)) ORDER BY d.day)
      FROM (SELECT (now() AT TIME ZONE 'UTC')::date - n AS day FROM generate_series(0, 29) n) d)
  );
$$;

CREATE OR REPLACE FUNCTION admin_list_jobs()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('name', name, 'updated_at', updated_at,
    'running', coalesce(lease_until > now(), false),
    'unfinished', cursor IS NOT NULL,
    'stopped', coalesce(lease_until <= now(), false)) ORDER BY name), '[]')
  FROM cron_jobs;
$$;

CREATE OR REPLACE FUNCTION admin_list_actions(p_limit integer, p_offset integer, p_action text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM admin_actions WHERE p_action IS NULL OR action = p_action),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC, a.id) FROM (
      SELECT * FROM admin_actions WHERE p_action IS NULL OR action = p_action
      ORDER BY created_at DESC, id LIMIT least(greatest(p_limit, 1), 200) OFFSET greatest(p_offset, 0)
    ) a), '[]'));
$$;

CREATE OR REPLACE FUNCTION admin_log_export(p_actor_id text, p_actor_login text, p_note text)
RETURNS void LANGUAGE sql SET search_path = public AS $$
  INSERT INTO admin_actions(actor_id, actor_login, action, reason)
  VALUES (p_actor_id, p_actor_login, 'export', left(p_note, 500));
$$;

-- Hide and restore change the block, the player and the log together.
-- Returns NULL for an unknown player; 'changed' is false when there was
-- nothing to do.
CREATE OR REPLACE FUNCTION admin_hide_player(
  p_user_id text, p_reason text, p_actor_id text, p_actor_login text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player users%ROWTYPE;
BEGIN
  SELECT * INTO player FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO leaderboard_blocks(user_id, reason, blocked_by, was_opted_in)
    VALUES (player.id, p_reason, p_actor_id, coalesce(player.leaderboard_opt_in, false))
    ON CONFLICT (user_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('changed', false, 'login', player.github_login);
  END IF;
  UPDATE users SET leaderboard_opt_in = false WHERE id = player.id;
  INSERT INTO admin_actions(actor_id, actor_login, action, target_id, target_login, reason)
    VALUES (p_actor_id, p_actor_login, 'hide', player.id, player.github_login, p_reason);
  RETURN jsonb_build_object('changed', true, 'login', player.github_login);
END;
$$;

CREATE OR REPLACE FUNCTION admin_restore_player(
  p_user_id text, p_reason text, p_actor_id text, p_actor_login text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player users%ROWTYPE; opted_in boolean;
BEGIN
  SELECT * INTO player FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  DELETE FROM leaderboard_blocks WHERE user_id = player.id RETURNING was_opted_in INTO opted_in;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('changed', false, 'login', player.github_login);
  END IF;
  UPDATE users SET leaderboard_opt_in = opted_in WHERE id = player.id;
  INSERT INTO admin_actions(actor_id, actor_login, action, target_id, target_login, reason)
    VALUES (p_actor_id, p_actor_login, 'restore', player.id, player.github_login, p_reason);
  RETURN jsonb_build_object('changed', true, 'login', player.github_login,
    'listed', opted_in AND coalesce(player.is_public, false),
    'is_sponsor', coalesce(player.is_sponsor, false), 'timezone', player.timezone);
END;
$$;

DO $$
DECLARE signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'admin_player_flags(integer,integer,integer,integer)', 'admin_player_rows()',
    'admin_list_players(jsonb)', 'admin_get_player(text)', 'admin_overview()',
    'admin_list_jobs()', 'admin_list_actions(integer,integer,text)',
    'admin_log_export(text,text,text)', 'admin_hide_player(text,text,text,text)',
    'admin_restore_player(text,text,text,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', signature);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION keep_blocked_players_off_boards() FROM PUBLIC, anon, authenticated;

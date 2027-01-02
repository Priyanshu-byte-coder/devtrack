-- The admin panel (/admin): hiding a player from the leaderboard, a log of
-- every admin action, and the queries behind the overview and the Players,
-- Review, Jobs and Log pages. Part 2 is 20270103000000_admin_insights.sql, part
-- 3 is 20270104000000_admin_growth.sql. Each function is in one file only, so
-- running one of the three again never undoes another.
--
-- Additive and safe to run more than once. Code deployed before this
-- migration keeps working. Only the service role can use any of it, and no
-- function returns emails, tokens, webhook addresses or IP addresses.

-- Players an admin took off the leaderboard. was_opted_in is what the player
-- chose, so restoring them gives that back. Keyed on the GitHub account with no
-- foreign key: deleting the DevTrack account and signing up again must not
-- lift the block.
CREATE TABLE IF NOT EXISTS leaderboard_blocks (
  github_id     text primary key,
  reason        text not null check (char_length(reason) between 5 and 500),
  blocked_by    text not null,
  was_opted_in  boolean not null,
  created_at    timestamptz not null default now()
);

-- Append-only. No foreign key to users: the record of what an admin did
-- outlives the account it was done to.
CREATE TABLE IF NOT EXISTS admin_actions (
  id                text primary key default gen_random_uuid()::text,
  actor_id          text not null,
  actor_login       text not null,
  action            text not null check (action in
    ('hide', 'restore', 'export', 'review', 'unreview', 'save_view', 'delete_view',
      'link_create', 'link_archive', 'link_restore')),
  target_id         text,
  target_github_id  text,
  target_login      text,
  reason            text check (char_length(reason) <= 500),
  created_at        timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS admin_actions_recent ON admin_actions(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_actions_target ON admin_actions(target_github_id, created_at DESC);

-- The next three tables are filled by parts 2 and 3. They are here because
-- admin_players() reads them.

-- A flagged player an admin looked at, with the numbers of the last 30 days
-- they saw. Goes with the account, unlike a block: whoever signs up again is
-- looked at again.
CREATE TABLE IF NOT EXISTS admin_reviews (
  user_id      text primary key references users(id) on delete cascade,
  flags        text[] not null,
  commits      integer not null,
  prs          integer not null,
  active_days  integer not null check (active_days > 0),
  note         text check (char_length(note) <= 500),
  reviewed_by  text not null,
  created_at   timestamptz not null default now()
);

-- Short links: /go/<code> sends people to a page on this site.
CREATE TABLE IF NOT EXISTS campaign_links (
  code              text primary key check (code ~ '^[a-z0-9][a-z0-9-]{2,31}$'),
  name              text not null check (char_length(name) between 1 and 80),
  destination       text not null check (char_length(destination) <= 300
    and destination ~ '^/([^/]|$)' and destination !~ '[\s\\]'
    and destination !~ '^/(go|api|auth|admin)([/?#]|$)'),
  source            text not null check (source ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  medium            text not null check (medium ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  campaign          text not null check (campaign ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  note              text check (char_length(note) <= 200),
  created_by        text not null,
  created_by_login  text not null,
  created_at        timestamptz not null default now(),
  archived_at       timestamptz
);

-- The first known source of an account, written once when it is created. A
-- NULL source means nothing was known, which is not the same as "direct".
CREATE TABLE IF NOT EXISTS signup_sources (
  user_id        text primary key references users(id) on delete cascade,
  source         text,
  medium         text,
  campaign       text,
  link_code      text references campaign_links(code) on delete set null,
  referrer_host  text,
  landing        text,
  via_user_id    text references users(id) on delete set null,
  created_at     timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS signup_sources_link ON signup_sources(link_code);
CREATE INDEX IF NOT EXISTS signup_sources_via ON signup_sources(via_user_id);

DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['admin_reviews', 'campaign_links', 'signup_sources'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM anon, authenticated', name);
    EXECUTE format('GRANT ALL ON TABLE %I TO service_role', name);
  END LOOP;
END;
$$;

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
    AND EXISTS (SELECT 1 FROM leaderboard_blocks WHERE github_id = NEW.github_id) THEN
    NEW.leaderboard_opt_in := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS keep_blocked_players_off_boards ON users;
CREATE TRIGGER keep_blocked_players_off_boards
  BEFORE INSERT OR UPDATE OF leaderboard_opt_in ON users
  FOR EACH ROW EXECUTE FUNCTION keep_blocked_players_off_boards();

-- When a job last finished its work. updated_at also moves when a run starts
-- or stops halfway, so it can't tell. A trigger sets it, so it works whichever
-- of the code and this migration is deployed first.
ALTER TABLE cron_jobs ADD COLUMN IF NOT EXISTS last_success_at timestamptz;

CREATE OR REPLACE FUNCTION note_cron_success()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.last_success_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS note_cron_success ON cron_jobs;
CREATE TRIGGER note_cron_success
  BEFORE UPDATE ON cron_jobs FOR EACH ROW
  WHEN (OLD.lease_token IS NOT NULL AND NEW.lease_token IS NULL AND NEW.cursor IS NULL)
  EXECUTE FUNCTION note_cron_success();

-- Why a player's last 30 days deserve a look. A flag is a hint, never a
-- verdict. Without active days there is nothing to judge.
-- This one, admin_in_range() and admin_in_place() read no tables and set no
-- search_path: with one, Postgres can't inline them and every row pays for it.
CREATE OR REPLACE FUNCTION admin_player_flags(
  p_commits integer, p_prs integer, p_reviews integer, p_active_days integer
) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_active_days > 0 THEN array_remove(ARRAY[
    CASE WHEN p_commits > 100 * p_active_days THEN 'commit_rate' END,
    CASE WHEN p_prs > 20 * p_active_days THEN 'pr_rate' END,
    CASE WHEN p_commits > 300 AND p_reviews = 0 AND p_active_days < 7 THEN 'burst' END
  ], NULL) ELSE '{}' END;
$$;

-- One row per player with what the panel shows: all of them, or p_ids. Stats
-- are the newest saved standing of the all-time board; a player never ranked
-- has none. The *_30d numbers, the rate and the flags are from the newest month
-- board instead: all-time commits cover years, all-time active days only the
-- last one.
-- `checked`: an admin looked at these flags. It ends when a new kind of flag
-- appears, when the number a flag judges is over half as high again as then, or
-- after 30 days: none of the days they looked at count any more.
CREATE OR REPLACE FUNCTION admin_players(p_ids text[] DEFAULT NULL)
RETURNS TABLE (
  id text, github_id text, login text, joined_at timestamptz, country text,
  region text, city text, college text, college_key text,
  is_sponsor boolean, has_email boolean, is_public boolean, status text,
  rank integer, score integer, tier text, streak integer, commits integer,
  prs integer, reviews integer, active_days integer, repos integer,
  stats_on date, level integer, xp bigint, commits_30d integer, prs_30d integer,
  reviews_30d integer, active_days_30d integer, commits_per_day integer,
  flags text[], checked boolean, source text, campaign text, via_login text
) LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT u.id, u.github_id, u.github_login, u.created_at, u.country,
    u.region, u.city, u.college, u.college_key,
    coalesce(u.is_sponsor, false), u.email IS NOT NULL, coalesce(u.is_public, false),
    CASE WHEN b.github_id IS NOT NULL THEN 'hidden'
      WHEN u.is_public AND u.leaderboard_opt_in THEN 'listed'
      ELSE 'opted_out' END,
    CASE WHEN b.github_id IS NULL AND u.is_public AND u.leaderboard_opt_in THEN s.rank END,
    s.score_v2, s.tier, s.streak, s.commits, s.prs, s.reviews, s.active_days, s.repos,
    s.captured_on, p.level, p.xp,
    m.commits, m.prs, m.reviews, m.active_days,
    m.commits / nullif(m.active_days, 0),
    f.flags,
    coalesce(f.flags <@ c.flags AND c.created_at > now() - interval '30 days'
      AND ('commit_rate' <> ALL (f.flags)
        OR m.commits::numeric / nullif(m.active_days, 0) <= 1.5 * c.commits / c.active_days)
      AND ('burst' <> ALL (f.flags) OR m.commits <= 1.5 * c.commits)
      AND ('pr_rate' <> ALL (f.flags)
        OR m.prs::numeric / nullif(m.active_days, 0) <= 1.5 * c.prs / c.active_days), false),
    o.source, o.campaign, v.github_login
  FROM users u
  LEFT JOIN leaderboard_blocks b ON b.github_id = u.github_id
  LEFT JOIN user_progress p ON p.user_id = u.id
  LEFT JOIN admin_reviews c ON c.user_id = u.id
  LEFT JOIN signup_sources o ON o.user_id = u.id
  LEFT JOIN users v ON v.id = o.via_user_id
  LEFT JOIN LATERAL (
    SELECT * FROM leaderboard_snapshots ls
    WHERE ls.user_id = u.id AND ls.period = 'all'
    ORDER BY ls.captured_on DESC LIMIT 1
  ) s ON true
  LEFT JOIN LATERAL (
    SELECT * FROM leaderboard_snapshots ls
    WHERE ls.user_id = u.id AND ls.period = 'month'
      -- Someone off the board keeps their last row, which says nothing about
      -- these 30 days. Against the newest save, so a late job changes nothing.
      AND ls.captured_on >= (
        SELECT max(captured_on) FROM leaderboard_snapshots WHERE period = 'month') - 2
    ORDER BY ls.captured_on DESC LIMIT 1
  ) m ON true
  CROSS JOIN LATERAL (
    SELECT admin_player_flags(m.commits, m.prs, m.reviews, m.active_days) AS flags
  ) f
  WHERE p_ids IS NULL OR u.id = ANY(p_ids);
$$;

-- Whether a value is inside p's <name>_min and <name>_max, when it has them.
CREATE OR REPLACE FUNCTION admin_in_range(p jsonb, p_name text, p_value integer)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT (p->>(p_name || '_min') IS NULL OR coalesce(p_value >= (p->>(p_name || '_min'))::integer, false))
    AND (p->>(p_name || '_max') IS NULL OR coalesce(p_value <= (p->>(p_name || '_max'))::integer, false));
$$;

-- Whether a player is in the place p asks for. Every key is optional. The
-- region '(none)' is for players without one, see NO_REGION in filters.ts.
CREATE OR REPLACE FUNCTION admin_in_place(
  p jsonb, p_country text, p_region text, p_city text, p_college_key text
) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT (p->'countries' IS NULL OR coalesce(p->'countries' ? p_country, false))
    AND (p->>'region' IS NULL OR coalesce(lower(p_region), '(none)') = lower(p->>'region'))
    AND (p->>'city' IS NULL OR coalesce(lower(p_city) = lower(p->>'city'), false))
    AND (p->>'college' IS NULL OR coalesce(p_college_key = p->>'college', false));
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
        WHEN 'reviews' THEN r.reviews
        WHEN 'level' THEN r.level
        WHEN 'rate' THEN r.commits_per_day
        WHEN 'rank' THEN r.rank
      END AS sort_number,
      CASE WHEN p->>'sort' = 'login' THEN lower(r.login) END AS sort_text
    FROM admin_players() r
    WHERE (p->>'q' IS NULL OR position(lower(p->>'q') IN lower(r.login)) > 0)
      AND (p->>'login' IS NULL OR lower(r.login) = lower(p->>'login'))
      AND (p->'tiers' IS NULL OR p->'tiers' ? r.tier)
      AND (p->>'status' IS NULL OR r.status = p->>'status')
      AND admin_in_place(p, r.country, r.region, r.city, r.college_key)
      AND (p->>'place' IS NULL OR CASE p->>'place'
        WHEN 'set' THEN r.country IS NOT NULL OR r.college IS NOT NULL
        WHEN 'none' THEN r.country IS NULL AND r.college IS NULL
        WHEN 'college' THEN r.college IS NOT NULL END)
      AND (p->>'source' IS NULL OR r.source = p->>'source')
      AND (p->>'joined_from' IS NULL OR r.joined_at >= (p->>'joined_from')::timestamptz)
      AND (p->>'joined_to' IS NULL OR r.joined_at < (p->>'joined_to')::date + 1)
      AND admin_in_range(p, 'score', r.score)
      AND admin_in_range(p, 'commits', r.commits)
      AND admin_in_range(p, 'rate', r.commits_per_day)
      AND admin_in_range(p, 'active', r.active_days)
      AND admin_in_range(p, 'prs', r.prs)
      AND admin_in_range(p, 'reviews', r.reviews)
      AND admin_in_range(p, 'streak', r.streak)
      AND admin_in_range(p, 'level', r.level)
      AND admin_in_range(p, 'rank', r.rank)
      AND (p->>'checked' IS NULL OR r.checked = (p->>'checked')::boolean)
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
    'sources', coalesce((
      SELECT jsonb_agg(DISTINCT s.source) FROM signup_sources s WHERE s.source IS NOT NULL), '[]')
  );
$$;

-- One player, with their rank over the last 90 days and what admins did to this
-- GitHub account, also before it was deleted and came back.
CREATE OR REPLACE FUNCTION admin_get_player(p_user_id text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT to_jsonb(r) || jsonb_build_object(
    'block', (SELECT jsonb_build_object('reason', b.reason, 'created_at', b.created_at,
        'was_opted_in', b.was_opted_in)
      FROM leaderboard_blocks b WHERE b.github_id = r.github_id),
    'review', (SELECT jsonb_build_object('note', c.note, 'created_at', c.created_at)
      FROM admin_reviews c WHERE c.user_id = r.id),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'day', s.captured_on, 'rank', s.rank, 'score', s.score_v2, 'commits', s.commits)
        ORDER BY s.captured_on)
      FROM leaderboard_snapshots s
      WHERE s.user_id = r.id AND s.period = 'all' AND s.captured_on > current_date - 90), '[]'),
    'actions', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
      FROM admin_actions a WHERE a.target_github_id = r.github_id), '[]'))
  FROM admin_players(ARRAY[p_user_id]) r;
$$;

-- Totals, tiers of listed players, and sign-ups per day for 30 days and per
-- hour for 24. new_30 counts the same UTC days as the chart, previous_30 the
-- 30 before. flagged leaves out players who were checked, like the Review page.
CREATE OR REPLACE FUNCTION admin_overview()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH r AS MATERIALIZED (SELECT *,
      (now() AT TIME ZONE 'UTC')::date - (joined_at AT TIME ZONE 'UTC')::date AS days_ago
    FROM admin_players())
  SELECT jsonb_build_object(
    'players', (SELECT count(*) FROM r),
    'new_7', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '7 days'),
    'previous_7', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '14 days'
      AND joined_at < now() - interval '7 days'),
    'new_30', (SELECT count(*) FROM r WHERE days_ago < 30),
    'previous_30', (SELECT count(*) FROM r WHERE days_ago BETWEEN 30 AND 59),
    'listed', (SELECT count(*) FROM r WHERE status = 'listed'),
    'hidden', (SELECT count(*) FROM r WHERE status = 'hidden'),
    'flagged', (SELECT count(*) FROM r
      WHERE status = 'listed' AND cardinality(flags) > 0 AND NOT checked),
    'tiers', coalesce((SELECT jsonb_object_agg(tier, n) FROM (
      SELECT tier, count(*) AS n FROM r WHERE status = 'listed' AND tier IS NOT NULL GROUP BY tier) t), '{}'),
    'signups', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'count', (
        SELECT count(*) FROM r WHERE r.days_ago = d.n)) ORDER BY d.day)
      FROM (SELECT n, (now() AT TIME ZONE 'UTC')::date - n AS day FROM generate_series(0, 29) n) d),
    'signups_24h', (SELECT jsonb_agg(jsonb_build_object('hour', h.hour, 'count', (
        SELECT count(*) FROM r WHERE r.joined_at >= h.hour
          AND r.joined_at < h.hour + interval '1 hour')) ORDER BY h.hour)
      FROM (SELECT date_trunc('hour', now(), 'UTC') - n * interval '1 hour' AS hour
        FROM generate_series(0, 23) n) h)
  );
$$;

-- saved_on is the day of the newest saved ranks: what the gamification job is
-- for, whatever its own row says. NULL on the other jobs.
CREATE OR REPLACE FUNCTION admin_list_jobs()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('name', name, 'updated_at', updated_at,
    'succeeded_at', last_success_at,
    'saved_on', CASE WHEN name = 'gamification' THEN
      (SELECT max(captured_on) FROM leaderboard_snapshots WHERE period = 'all') END,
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
  INSERT INTO leaderboard_blocks(github_id, reason, blocked_by, was_opted_in)
    VALUES (player.github_id, p_reason, p_actor_id, coalesce(player.leaderboard_opt_in, false))
    ON CONFLICT (github_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('changed', false, 'login', player.github_login);
  END IF;
  UPDATE users SET leaderboard_opt_in = false WHERE id = player.id;
  INSERT INTO admin_actions(actor_id, actor_login, action, target_id, target_github_id, target_login, reason)
    VALUES (p_actor_id, p_actor_login, 'hide', player.id, player.github_id, player.github_login, p_reason);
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
  DELETE FROM leaderboard_blocks WHERE github_id = player.github_id
    RETURNING was_opted_in INTO opted_in;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('changed', false, 'login', player.github_login);
  END IF;
  UPDATE users SET leaderboard_opt_in = opted_in WHERE id = player.id;
  INSERT INTO admin_actions(actor_id, actor_login, action, target_id, target_github_id, target_login, reason)
    VALUES (p_actor_id, p_actor_login, 'restore', player.id, player.github_id, player.github_login, p_reason);
  RETURN jsonb_build_object('changed', true, 'login', player.github_login,
    'listed', opted_in AND coalesce(player.is_public, false),
    'is_sponsor', coalesce(player.is_sponsor, false), 'timezone', player.timezone);
END;
$$;

DO $$
DECLARE signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'admin_player_flags(integer,integer,integer,integer)', 'admin_players(text[])',
    'admin_in_range(jsonb,text,integer)', 'admin_in_place(jsonb,text,text,text,text)',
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
REVOKE ALL ON FUNCTION note_cron_success() FROM PUBLIC, anon, authenticated;

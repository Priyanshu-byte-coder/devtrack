-- Admin panel, part 2: place filters, growth and place statistics, bulk
-- hiding, review marks and saved views.
--
-- Safe to run more than once. Code deployed for 20270102000000_admin_panel.sql
-- keeps working: its functions keep their arguments and only return more.
-- Only the service role can use any of it, and no function returns emails,
-- tokens, webhook addresses or IP addresses.

-- A flagged player someone has looked at. flags and commits are what they saw.
CREATE TABLE IF NOT EXISTS admin_reviews (
  user_id      text primary key references users(id) on delete cascade,
  flags        text[] not null,
  commits      integer not null,
  note         text check (char_length(note) <= 500),
  reviewed_by  text not null,
  created_at   timestamptz not null default now()
);

-- Filters of the Players table under a name, shared by all admins.
CREATE TABLE IF NOT EXISTS admin_views (
  id           text primary key default gen_random_uuid()::text,
  name         text not null check (char_length(name) between 1 and 40),
  query        text not null check (char_length(query) <= 2000),
  owner_login  text not null,
  created_at   timestamptz not null default now()
);

CREATE UNIQUE INDEX IF NOT EXISTS admin_views_name ON admin_views(lower(name));

ALTER TABLE admin_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_reviews FROM anon, authenticated;
GRANT ALL ON TABLE admin_reviews TO service_role;

ALTER TABLE admin_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_views FROM anon, authenticated;
GRANT ALL ON TABLE admin_views TO service_role;

ALTER TABLE admin_actions DROP CONSTRAINT IF EXISTS admin_actions_action_check;
ALTER TABLE admin_actions ADD CONSTRAINT admin_actions_action_check CHECK (
  action IN ('hide', 'restore', 'export', 'review', 'unreview', 'save_view', 'delete_view')
);

-- One row per player with what the panel shows: all of them, or p_ids.
-- Takes the place of admin_player_rows(). `checked` ends when a new kind of
-- flag appears or the commits have grown by half since the check.
CREATE OR REPLACE FUNCTION admin_players(p_ids text[] DEFAULT NULL)
RETURNS TABLE (
  id text, github_id text, login text, joined_at timestamptz, country text,
  region text, city text, college text, college_key text,
  is_sponsor boolean, has_email boolean, is_public boolean, status text,
  rank integer, score integer, tier text, streak integer, commits integer,
  prs integer, reviews integer, active_days integer, repos integer,
  stats_on date, level integer, xp bigint, commits_per_day integer,
  flags text[], checked boolean
) LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT u.id, u.github_id, u.github_login, u.created_at, u.country,
    u.region, u.city, u.college, u.college_key,
    coalesce(u.is_sponsor, false), u.email IS NOT NULL, coalesce(u.is_public, false),
    CASE WHEN b.user_id IS NOT NULL THEN 'hidden'
      WHEN u.is_public AND u.leaderboard_opt_in THEN 'listed'
      ELSE 'opted_out' END,
    CASE WHEN b.user_id IS NULL AND u.is_public AND u.leaderboard_opt_in THEN s.rank END,
    s.score_v2, s.tier, s.streak, s.commits, s.prs, s.reviews, s.active_days, s.repos,
    s.captured_on, p.level, p.xp,
    (s.commits / greatest(s.active_days, 1))::integer,
    f.flags,
    coalesce(f.flags <@ v.flags AND s.commits <= v.commits * 1.5, false)
  FROM users u
  LEFT JOIN leaderboard_blocks b ON b.user_id = u.id
  LEFT JOIN user_progress p ON p.user_id = u.id
  LEFT JOIN admin_reviews v ON v.user_id = u.id
  LEFT JOIN LATERAL (
    SELECT * FROM leaderboard_snapshots ls
    WHERE ls.user_id = u.id AND ls.period = 'all'
    ORDER BY ls.captured_on DESC LIMIT 1
  ) s ON true
  CROSS JOIN LATERAL (
    SELECT coalesce(admin_player_flags(s.commits, s.prs, s.reviews, s.active_days), '{}') AS flags
  ) f
  WHERE p_ids IS NULL OR u.id = ANY(p_ids);
$$;

-- Whether a value is inside p's <name>_min and <name>_max, when it has them.
CREATE OR REPLACE FUNCTION admin_in_range(p jsonb, p_name text, p_value integer)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT (p->>(p_name || '_min') IS NULL OR coalesce(p_value >= (p->>(p_name || '_min'))::integer, false))
    AND (p->>(p_name || '_max') IS NULL OR coalesce(p_value <= (p->>(p_name || '_max'))::integer, false));
$$;

-- Whether a player is in the place p asks for. Every key is optional.
CREATE OR REPLACE FUNCTION admin_in_place(
  p jsonb, p_country text, p_region text, p_city text, p_college_key text
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT (p->'countries' IS NULL OR coalesce(p->'countries' ? p_country, false))
    AND (p->>'country' IS NULL OR coalesce(p_country = p->>'country', false))
    AND (p->>'region' IS NULL OR coalesce(lower(p_region) = lower(p->>'region'), false))
    AND (p->>'city' IS NULL OR coalesce(lower(p_city) = lower(p->>'city'), false))
    AND (p->>'college' IS NULL OR coalesce(p_college_key = p->>'college', false));
$$;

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
      AND (p->'tiers' IS NULL OR p->'tiers' ? r.tier)
      AND (p->>'status' IS NULL OR r.status = p->>'status')
      AND admin_in_place(p, r.country, r.region, r.city, r.college_key)
      AND (p->>'place' IS NULL OR CASE p->>'place'
        WHEN 'set' THEN r.country IS NOT NULL OR r.college IS NOT NULL
        WHEN 'none' THEN r.country IS NULL AND r.college IS NULL
        WHEN 'college' THEN r.college IS NOT NULL END)
      AND (p->>'joined_from' IS NULL OR r.joined_at >= (p->>'joined_from')::timestamptz)
      AND (p->>'joined_to' IS NULL OR r.joined_at < (p->>'joined_to')::date + 1)
      AND admin_in_range(p, 'score', r.score)
      AND admin_in_range(p, 'commits', r.commits)
      AND admin_in_range(p, 'streak', r.streak)
      AND admin_in_range(p, 'prs', r.prs)
      AND admin_in_range(p, 'reviews', r.reviews)
      AND admin_in_range(p, 'active', r.active_days)
      AND admin_in_range(p, 'rate', r.commits_per_day)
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
    'countries', coalesce((
      SELECT jsonb_agg(DISTINCT u.country) FROM users u WHERE u.country IS NOT NULL), '[]')
  );
$$;

CREATE OR REPLACE FUNCTION admin_get_player(p_user_id text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT to_jsonb(r) || jsonb_build_object(
    'block', (SELECT jsonb_build_object('reason', b.reason, 'created_at', b.created_at,
        'was_opted_in', b.was_opted_in)
      FROM leaderboard_blocks b WHERE b.user_id = r.id),
    'review', (SELECT jsonb_build_object('note', v.note, 'created_at', v.created_at)
      FROM admin_reviews v WHERE v.user_id = r.id),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'day', s.captured_on, 'rank', s.rank, 'score', s.score_v2, 'commits', s.commits)
        ORDER BY s.captured_on)
      FROM leaderboard_snapshots s
      WHERE s.user_id = r.id AND s.period = 'all' AND s.captured_on > current_date - 90), '[]'),
    'actions', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
      FROM admin_actions a WHERE a.target_id = r.id), '[]'))
  FROM admin_players(ARRAY[p_user_id]) r;
$$;

-- flagged leaves out players who were checked, like the Review page.
CREATE OR REPLACE FUNCTION admin_overview()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH r AS MATERIALIZED (SELECT * FROM admin_players())
  SELECT jsonb_build_object(
    'players', (SELECT count(*) FROM r),
    'new_7', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '7 days'),
    'new_30', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '30 days'),
    'previous_7', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '14 days'
      AND joined_at < now() - interval '7 days'),
    'previous_30', (SELECT count(*) FROM r WHERE joined_at >= now() - interval '60 days'
      AND joined_at < now() - interval '30 days'),
    'listed', (SELECT count(*) FROM r WHERE status = 'listed'),
    'hidden', (SELECT count(*) FROM r WHERE status = 'hidden'),
    'flagged', (SELECT count(*) FROM r
      WHERE status = 'listed' AND cardinality(flags) > 0 AND NOT checked),
    'tiers', coalesce((SELECT jsonb_object_agg(tier, n) FROM (
      SELECT tier, count(*) AS n FROM r WHERE status = 'listed' AND tier IS NOT NULL GROUP BY tier) t), '{}'),
    'signups', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'count', (
        SELECT count(*) FROM r WHERE (r.joined_at AT TIME ZONE 'UTC')::date = d.day)) ORDER BY d.day)
      FROM (SELECT (now() AT TIME ZONE 'UTC')::date - n AS day FROM generate_series(0, 29) n) d)
  );
$$;

-- Nothing calls it any more.
DROP FUNCTION IF EXISTS admin_player_rows();

-- Countries, states, cities or colleges with their players. A place is one
-- row whatever the case it was typed in, under its most common spelling.
-- p: kind (required), q, country, sort, dir, limit, offset.
CREATE OR REPLACE FUNCTION admin_places(p jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH r AS (
    SELECT *,
      CASE WHEN p->>'kind' <> 'college' THEN country END AS group_country,
      CASE WHEN p->>'kind' IN ('region', 'city') THEN lower(region) END AS group_region,
      CASE p->>'kind' WHEN 'country' THEN country WHEN 'region' THEN lower(region)
        WHEN 'city' THEN lower(city) WHEN 'college' THEN college_key END AS key,
      CASE p->>'kind' WHEN 'country' THEN country WHEN 'region' THEN region
        WHEN 'city' THEN city WHEN 'college' THEN college END AS spelling
    FROM admin_players()
    WHERE p->>'country' IS NULL OR country = p->>'country'
  ), places AS (
    SELECT key, group_country AS country,
      CASE WHEN group_region IS NOT NULL THEN mode() WITHIN GROUP (ORDER BY region) END AS region,
      mode() WITHIN GROUP (ORDER BY spelling) AS name,
      count(*)::integer AS players,
      (count(*) FILTER (WHERE status = 'listed'))::integer AS listed,
      (count(*) FILTER (WHERE joined_at >= now() - interval '30 days'))::integer AS new_30,
      (count(*) FILTER (WHERE joined_at >= now() - interval '60 days'
        AND joined_at < now() - interval '30 days'))::integer AS previous_30,
      round(avg(score) FILTER (WHERE status = 'listed'))::integer AS average_score,
      (array_agg(jsonb_build_object('id', id, 'login', login, 'score', score)
        ORDER BY score DESC NULLS LAST, id)
        FILTER (WHERE status = 'listed' AND score IS NOT NULL))[1] AS top
    FROM r WHERE key IS NOT NULL
    GROUP BY key, group_country, group_region
  ), matching AS (
    SELECT *, CASE p->>'sort' WHEN 'listed' THEN listed WHEN 'new' THEN new_30
      WHEN 'score' THEN average_score WHEN 'name' THEN NULL ELSE players END AS sort_number
    FROM places
    WHERE p->>'q' IS NULL OR position(lower(p->>'q') IN lower(name)) > 0
  ), page AS (
    SELECT row_number() OVER (ORDER BY
        CASE WHEN p->>'dir' = 'asc' THEN sort_number END ASC NULLS LAST,
        CASE WHEN p->>'dir' IS DISTINCT FROM 'asc' THEN sort_number END DESC NULLS LAST,
        CASE WHEN p->>'sort' = 'name' AND p->>'dir' = 'desc' THEN lower(name) END DESC,
        lower(name), country, lower(region)
      ) AS position, matching.*
    FROM matching
    ORDER BY 1
    LIMIT least(greatest(coalesce((p->>'limit')::integer, 50), 1), 5000)
    OFFSET greatest(coalesce((p->>'offset')::integer, 0), 0)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM matching),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(page) - 'position' - 'sort_number' ORDER BY position)
      FROM page), '[]'));
$$;

-- What the place filters offer, most players first.
CREATE OR REPLACE FUNCTION admin_place_options()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT jsonb_build_object(
    'countries', coalesce((SELECT jsonb_agg(jsonb_build_object('country', country, 'players', n)
      ORDER BY n DESC, country) FROM (
        SELECT country, count(*) AS n FROM users WHERE country IS NOT NULL GROUP BY country) c), '[]'),
    'regions', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'country', country, 'region', name, 'players', n) ORDER BY n DESC, name) FROM (
        SELECT country, mode() WITHIN GROUP (ORDER BY region) AS name, count(*) AS n
        FROM users WHERE country IS NOT NULL AND region IS NOT NULL
        GROUP BY country, lower(region) ORDER BY n DESC LIMIT 1000) s), '[]'),
    'cities', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'country', country, 'region', region, 'city', name, 'players', n) ORDER BY n DESC, name) FROM (
        SELECT country, mode() WITHIN GROUP (ORDER BY region) AS region,
          mode() WITHIN GROUP (ORDER BY city) AS name, count(*) AS n
        FROM users WHERE country IS NOT NULL AND city IS NOT NULL
        GROUP BY country, lower(region), lower(city) ORDER BY n DESC LIMIT 1000) t), '[]'),
    'colleges', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'key', college_key, 'name', name, 'players', n) ORDER BY n DESC, name) FROM (
        SELECT college_key, mode() WITHIN GROUP (ORDER BY college) AS name, count(*) AS n
        FROM users WHERE college_key <> '' GROUP BY college_key ORDER BY n DESC LIMIT 1000) k), '[]')
  );
$$;

-- The graphs of the Insights page for the last p.days days (UTC), for the
-- place in p. Board history has only the days that were saved; over more than
-- 30 days it has every p.step-th day, counted back from today.
CREATE OR REPLACE FUNCTION admin_insights(p jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH settings AS (
    SELECT least(greatest((p->>'days')::integer, 7), 365) AS days,
      least(greatest(coalesce((p->>'step')::integer, 1), 1), 30) AS step,
      (now() AT TIME ZONE 'UTC')::date AS today
  ), r AS MATERIALIZED (
    SELECT a.*, (a.joined_at AT TIME ZONE 'UTC')::date AS joined_on FROM admin_players() a
    WHERE admin_in_place(p, a.country, a.region, a.city, a.college_key)
  ), growth AS (
    SELECT d.day, count(r.id) AS signups
    FROM settings, LATERAL (SELECT today - n AS day FROM generate_series(0, days - 1) n) d
    LEFT JOIN r ON r.joined_on = d.day
    GROUP BY d.day
  ), board AS (
    SELECT s.captured_on AS day, count(*) AS listed,
      count(*) FILTER (WHERE s.streak > 0) AS streaking,
      count(*) FILTER (WHERE s.tier = 'bronze') AS bronze,
      count(*) FILTER (WHERE s.tier = 'silver') AS silver,
      count(*) FILTER (WHERE s.tier = 'gold') AS gold,
      count(*) FILTER (WHERE s.tier = 'platinum') AS platinum,
      count(*) FILTER (WHERE s.tier = 'diamond') AS diamond,
      count(*) FILTER (WHERE s.tier = 'legend') AS legend
    FROM settings, leaderboard_snapshots s
    JOIN r ON r.id = s.user_id
    WHERE s.period = 'all' AND s.captured_on = ANY(ARRAY(
      SELECT today - n FROM settings, generate_series(0, days - 1, step) n))
    GROUP BY s.captured_on
  )
  SELECT jsonb_build_object(
    'players', (SELECT count(*) FROM r),
    'signups', (SELECT sum(signups) FROM growth),
    'previous_signups', (SELECT count(*) FROM r, settings
      WHERE joined_on > today - 2 * days AND joined_on <= today - days),
    'growth', (SELECT jsonb_agg(jsonb_build_object('day', g.day, 'signups', g.signups,
        'total', g.total) ORDER BY g.day) FROM (
      SELECT day, signups, sum(signups) OVER (ORDER BY day)
        + (SELECT count(*) FROM r, settings WHERE joined_on <= today - days) AS total
      FROM growth) g),
    'board', coalesce((SELECT jsonb_agg(to_jsonb(board) ORDER BY day) FROM board), '[]'),
    'scores', (SELECT jsonb_agg(jsonb_build_object('from', b * 100, 'count', (
        SELECT count(*) FROM r WHERE status = 'listed' AND score IS NOT NULL
          AND least(score / 100, 9) = b)) ORDER BY b)
      FROM generate_series(0, 9) b),
    'steps', (SELECT jsonb_build_object(
        'public', count(*) FILTER (WHERE is_public),
        'listed', count(*) FILTER (WHERE status = 'listed'),
        'place', count(*) FILTER (WHERE country IS NOT NULL OR college IS NOT NULL),
        'college', count(*) FILTER (WHERE college IS NOT NULL)) FROM r),
    'countries', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY players DESC, key) FROM (
      SELECT country AS key, country AS name, count(*) AS players FROM r WHERE country IS NOT NULL
      GROUP BY country ORDER BY 3 DESC, 1 LIMIT 10) t), '[]'),
    'states', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY players DESC, key) FROM (
      SELECT lower(region) AS key, mode() WITHIN GROUP (ORDER BY region) AS name, count(*) AS players
      FROM r WHERE country = 'IN' AND region IS NOT NULL
      GROUP BY lower(region) ORDER BY 3 DESC, 1 LIMIT 10) t), '[]'),
    'colleges', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY players DESC, key) FROM (
      SELECT college_key AS key, mode() WITHIN GROUP (ORDER BY college) AS name, count(*) AS players
      FROM r WHERE college IS NOT NULL
      GROUP BY college_key ORDER BY 3 DESC, 1 LIMIT 10) t), '[]')
  );
$$;

-- Hides or restores several players, all or none of them. In id order, so two
-- admins at once can't lock each other out.
CREATE OR REPLACE FUNCTION admin_moderate_players(
  p_action text, p_user_ids text[], p_reason text, p_actor_id text, p_actor_login text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player_id text; result jsonb; results jsonb := '[]';
BEGIN
  IF p_action NOT IN ('hide', 'restore') OR cardinality(p_user_ids) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Unknown action, or not 1 to 50 players';
  END IF;
  FOR player_id IN SELECT DISTINCT unnest(p_user_ids) ORDER BY 1 LOOP
    result := CASE p_action
      WHEN 'hide' THEN admin_hide_player(player_id, p_reason, p_actor_id, p_actor_login)
      ELSE admin_restore_player(player_id, p_reason, p_actor_id, p_actor_login) END;
    IF result IS NULL THEN RAISE EXCEPTION 'No such player'; END IF;
    results := results || (result || jsonb_build_object('id', player_id));
  END LOOP;
  RETURN results;
END;
$$;

-- Marks a flagged player as checked, or takes the mark back. Returns NULL for
-- an unknown player; 'changed' is false when there was nothing to do.
CREATE OR REPLACE FUNCTION admin_review_player(
  p_user_id text, p_checked boolean, p_note text, p_actor_id text, p_actor_login text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player record;
BEGIN
  SELECT * INTO player FROM admin_players(ARRAY[p_user_id]);
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_checked THEN
    IF player.checked OR cardinality(player.flags) = 0 THEN
      RETURN jsonb_build_object('changed', false);
    END IF;
    INSERT INTO admin_reviews(user_id, flags, commits, note, reviewed_by)
      VALUES (player.id, player.flags, player.commits, p_note, p_actor_id)
      ON CONFLICT (user_id) DO UPDATE SET flags = EXCLUDED.flags, commits = EXCLUDED.commits,
        note = EXCLUDED.note, reviewed_by = EXCLUDED.reviewed_by, created_at = now();
  ELSE
    DELETE FROM admin_reviews WHERE user_id = player.id;
    IF NOT FOUND THEN RETURN jsonb_build_object('changed', false); END IF;
  END IF;
  INSERT INTO admin_actions(actor_id, actor_login, action, target_id, target_login, reason)
    VALUES (p_actor_id, p_actor_login, CASE WHEN p_checked THEN 'review' ELSE 'unreview' END,
      player.id, player.login, p_note);
  RETURN jsonb_build_object('changed', true);
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_views()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY lower(v.name)), '[]') FROM admin_views v;
$$;

-- False when the name is taken or there are 30 views already.
CREATE OR REPLACE FUNCTION admin_save_view(
  p_name text, p_query text, p_actor_id text, p_actor_login text
) RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM admin_views) >= 30 THEN RETURN false; END IF;
  INSERT INTO admin_views(name, query, owner_login) VALUES (p_name, p_query, p_actor_login)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO admin_actions(actor_id, actor_login, action, reason)
    VALUES (p_actor_id, p_actor_login, 'save_view', p_name);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION admin_delete_view(p_id text, p_actor_id text, p_actor_login text)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
DECLARE view_name text;
BEGIN
  DELETE FROM admin_views WHERE id = p_id RETURNING name INTO view_name;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO admin_actions(actor_id, actor_login, action, reason)
    VALUES (p_actor_id, p_actor_login, 'delete_view', view_name);
  RETURN true;
END;
$$;

DO $$
DECLARE signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'admin_players(text[])', 'admin_in_range(jsonb,text,integer)',
    'admin_in_place(jsonb,text,text,text,text)', 'admin_list_players(jsonb)',
    'admin_get_player(text)', 'admin_overview()', 'admin_places(jsonb)',
    'admin_place_options()', 'admin_insights(jsonb)',
    'admin_moderate_players(text,text[],text,text,text)',
    'admin_review_player(text,boolean,text,text,text)', 'admin_list_views()',
    'admin_save_view(text,text,text,text)', 'admin_delete_view(text,text,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', signature);
  END LOOP;
END;
$$;

-- Admin panel, part 2: place statistics, the Insights graphs, hiding several
-- players at once, marking flagged players as checked and saved views.
--
-- Needs 20270102000000_admin_panel.sql. Additive and safe to run more than
-- once. Only the service role can use any of it, and no function returns emails,
-- tokens, webhook addresses or IP addresses.

-- Filters of the Players table under a name, shared by all admins.
CREATE TABLE IF NOT EXISTS admin_views (
  id           text primary key default gen_random_uuid()::text,
  name         text not null check (char_length(name) between 1 and 40),
  query        text not null check (char_length(query) <= 2000),
  owner_login  text not null,
  created_at   timestamptz not null default now()
);

CREATE UNIQUE INDEX IF NOT EXISTS admin_views_name ON admin_views(lower(name));

ALTER TABLE admin_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_views FROM anon, authenticated;
GRANT ALL ON TABLE admin_views TO service_role;

-- Countries, states, cities or colleges with their players. A place is one
-- row whatever the case it was typed in, under its most common spelling.
-- new_30 counts the same UTC days as the overview. Colleges aren't split by
-- country: theirs is the one in p, so a row says which players it counts.
-- p: kind (required), q, country, sort, dir, limit, offset.
CREATE OR REPLACE FUNCTION admin_places(p jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH r AS (
    SELECT *, (now() AT TIME ZONE 'UTC')::date - (joined_at AT TIME ZONE 'UTC')::date AS days_ago,
      CASE WHEN p->>'kind' = 'college' THEN p->>'country' ELSE country END AS group_country,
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
      (count(*) FILTER (WHERE days_ago < 30))::integer AS new_30,
      (count(*) FILTER (WHERE days_ago BETWEEN 30 AND 59))::integer AS previous_30,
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
-- place in p. Board history has every p.step-th day, counted back from the
-- newest saved one. Days that weren't saved are left out; a saved day on which
-- nobody here was ranked has zeros.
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
  ), saved AS (
    SELECT DISTINCT s.captured_on AS day FROM settings, leaderboard_snapshots s
    WHERE s.period = 'all' AND s.captured_on > today - days AND s.captured_on = ANY(ARRAY(
      SELECT (SELECT max(captured_on) FROM leaderboard_snapshots WHERE period = 'all') - n
      FROM settings, generate_series(0, days - 1, step) n))
  ), board AS (
    SELECT d.day, count(s.user_id) AS listed,
      count(*) FILTER (WHERE s.streak > 0) AS streaking,
      count(*) FILTER (WHERE s.tier = 'bronze') AS bronze,
      count(*) FILTER (WHERE s.tier = 'silver') AS silver,
      count(*) FILTER (WHERE s.tier = 'gold') AS gold,
      count(*) FILTER (WHERE s.tier = 'platinum') AS platinum,
      count(*) FILTER (WHERE s.tier = 'diamond') AS diamond,
      count(*) FILTER (WHERE s.tier = 'legend') AS legend
    FROM saved d
    LEFT JOIN (leaderboard_snapshots s JOIN r ON r.id = s.user_id)
      ON s.period = 'all' AND s.captured_on = d.day
    GROUP BY d.day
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

-- Marks a flagged player as checked, with the 30-day numbers they have now, or
-- takes the mark back. p_flags are the flags the admin saw: one that appeared
-- since must not be marked unseen. Returns NULL for an unknown player; 'changed'
-- is false when there was nothing to do or a flag is new.
CREATE OR REPLACE FUNCTION admin_review_player(
  p_user_id text, p_checked boolean, p_flags text[], p_note text,
  p_actor_id text, p_actor_login text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player record;
BEGIN
  SELECT * INTO player FROM admin_players(ARRAY[p_user_id]);
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_checked THEN
    IF player.checked OR cardinality(player.flags) = 0
      OR (player.flags <@ p_flags) IS NOT TRUE THEN
      RETURN jsonb_build_object('changed', false);
    END IF;
    INSERT INTO admin_reviews(user_id, flags, commits, prs, active_days, note, reviewed_by)
      VALUES (player.id, player.flags, player.commits_30d, player.prs_30d,
        player.active_days_30d, p_note, p_actor_id)
      ON CONFLICT (user_id) DO UPDATE SET flags = EXCLUDED.flags, commits = EXCLUDED.commits,
        prs = EXCLUDED.prs, active_days = EXCLUDED.active_days, note = EXCLUDED.note,
        reviewed_by = EXCLUDED.reviewed_by, created_at = now();
  ELSE
    DELETE FROM admin_reviews WHERE user_id = player.id;
    IF NOT FOUND THEN RETURN jsonb_build_object('changed', false); END IF;
  END IF;
  INSERT INTO admin_actions(actor_id, actor_login, action, target_id, target_github_id, target_login, reason)
    VALUES (p_actor_id, p_actor_login, CASE WHEN p_checked THEN 'review' ELSE 'unreview' END,
      player.id, player.github_id, player.login, p_note);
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
    'admin_places(jsonb)', 'admin_place_options()', 'admin_insights(jsonb)',
    'admin_moderate_players(text,text[],text,text,text)',
    'admin_review_player(text,boolean,text[],text,text,text)', 'admin_list_views()',
    'admin_save_view(text,text,text,text)', 'admin_delete_view(text,text,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', signature);
  END LOOP;
END;
$$;

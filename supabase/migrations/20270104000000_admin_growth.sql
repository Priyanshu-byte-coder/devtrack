-- Growth: where sign-ups come from, short links, active days and deletions,
-- with the queries behind /admin/growth and /admin/links.
--
-- Additive and safe to run more than once, after 20270102000000_admin_panel.
-- Code deployed before this migration keeps working. Only the service role can
-- use any of it, and no function returns emails, tokens or IP addresses.
-- Every day is a UTC day.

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

CREATE TABLE IF NOT EXISTS campaign_clicks (
  code    text not null references campaign_links(code) on delete cascade,
  day     date not null,
  clicks  integer not null default 0 check (clicks >= 0),
  primary key (code, day)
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

-- Days on which someone opened DevTrack signed in. No time, page or device.
CREATE TABLE IF NOT EXISTS user_activity_days (
  user_id  text not null references users(id) on delete cascade,
  day      date not null,
  primary key (user_id, day)
);

CREATE INDEX IF NOT EXISTS user_activity_days_day ON user_activity_days(day);

-- How many accounts were deleted, without saying whose.
CREATE TABLE IF NOT EXISTS account_deletions (
  id          bigint generated always as identity primary key,
  joined_on   date,
  deleted_on  date not null
);

DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['campaign_links', 'campaign_clicks', 'signup_sources',
    'user_activity_days', 'account_deletions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM anon, authenticated', name);
    EXECUTE format('GRANT ALL ON TABLE %I TO service_role', name);
  END LOOP;
END;
$$;

-- The same as in the baseline, plus the account_deletions row.
CREATE OR REPLACE FUNCTION delete_app_user(p_user_id text, p_github_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE joined timestamptz;
BEGIN
  SELECT created_at INTO joined FROM users WHERE id = p_user_id AND github_id = p_github_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM collaboration_rooms WHERE id IN (SELECT room_id FROM room_members WHERE github_id = p_github_id AND role = 'owner');
  DELETE FROM room_messages WHERE sender_github_id = p_github_id;
  DELETE FROM room_members WHERE github_id = p_github_id;
  DELETE FROM room_invitations WHERE github_id = p_github_id;
  DELETE FROM users WHERE id = p_user_id AND github_id = p_github_id;
  INSERT INTO account_deletions(joined_on, deleted_on)
    VALUES ((joined AT TIME ZONE 'UTC')::date, (now() AT TIME ZONE 'UTC')::date);
  RETURN true;
END;
$$;

-- Where a new account came from. Accounts older than ten minutes and accounts
-- that already have a row are left alone; true when a row was written. The
-- values come from a cookie, so anything malformed becomes NULL.
CREATE OR REPLACE FUNCTION record_signup_source(p_user_id text, p jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
DECLARE tag text := '^[a-z0-9][a-z0-9._-]{0,39}$'; host text := '^[a-z0-9][a-z0-9._-]{0,79}$';
BEGIN
  INSERT INTO signup_sources(user_id, source, medium, campaign, link_code,
    referrer_host, landing, via_user_id)
  SELECT u.id,
    -- As long as a host name: an unlisted site is its own source.
    substring(lower(p->>'source') FROM host),
    substring(lower(p->>'medium') FROM tag),
    substring(lower(p->>'campaign') FROM tag),
    (SELECT l.code FROM campaign_links l WHERE l.code = lower(p->>'content')),
    substring(lower(p->>'referrer_host') FROM host),
    substring(lower(p->>'landing') FROM tag),
    -- A given-up username can be on two rows: take whoever signed in last.
    (SELECT v.id FROM users v
      WHERE lower(v.github_login) = lower(p->>'via_login') AND v.id <> u.id
      ORDER BY v.updated_at DESC NULLS LAST, v.id LIMIT 1)
  FROM users u
  WHERE u.id = p_user_id AND u.created_at > now() - interval '10 minutes'
  ON CONFLICT (user_id) DO NOTHING;
  RETURN FOUND;
END;
$$;

-- Where a short link goes, or NULL for an unknown code. An archived link still
-- works, because it is out there in old messages, but is no longer counted.
CREATE OR REPLACE FUNCTION open_campaign_link(p_code text, p_count boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE link campaign_links%ROWTYPE;
BEGIN
  SELECT * INTO link FROM campaign_links WHERE code = p_code;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_count AND link.archived_at IS NULL THEN
    INSERT INTO campaign_clicks(code, day, clicks)
      VALUES (link.code, (now() AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT (code, day) DO UPDATE SET clicks = campaign_clicks.clicks + 1;
  END IF;
  RETURN jsonb_build_object('destination', link.destination, 'source', link.source,
    'medium', link.medium, 'campaign', link.campaign);
END;
$$;

-- Someone was here today. The first visit of a day also removes days older
-- than 400, for everyone: someone who never returns would keep theirs forever.
CREATE OR REPLACE FUNCTION record_activity_day(p_user_id text)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  INSERT INTO user_activity_days(user_id, day)
    SELECT id, today FROM users WHERE id = p_user_id
    ON CONFLICT DO NOTHING;
  IF FOUND THEN
    DELETE FROM user_activity_days WHERE day < today - 400;
  END IF;
END;
$$;

-- One row per account: how it arrived and whether it stayed. came_back means a
-- visit seven or more days after joining. Only accounts in could_return can
-- have one: joined at least seven days ago, and not before visits were recorded.
CREATE OR REPLACE FUNCTION admin_signups()
RETURNS TABLE (
  user_id text, joined_on date, source text, campaign text, link_code text,
  via_user_id text, set_goal boolean, could_return boolean, came_back boolean
) LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT j.id, j.joined_on, s.source, s.campaign, s.link_code, s.via_user_id,
    EXISTS (SELECT 1 FROM goals g WHERE g.user_id = j.id),
    j.could_return,
    j.could_return AND EXISTS (SELECT 1 FROM user_activity_days a
      WHERE a.user_id = j.id AND a.day >= j.joined_on + 7)
  FROM (
    SELECT u.id, d.joined_on, coalesce(d.joined_on <= (now() AT TIME ZONE 'UTC')::date - 7
      AND d.joined_on >= (SELECT min(day) FROM user_activity_days), false) AS could_return
    FROM users u, LATERAL (SELECT (u.created_at AT TIME ZONE 'UTC')::date AS joined_on) d
  ) j
  LEFT JOIN signup_sources s ON s.user_id = j.id;
$$;

-- Everything on /admin/growth, for the last p_days days including today.
CREATE OR REPLACE FUNCTION admin_growth(p_days integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH t AS MATERIALIZED (
    SELECT (now() AT TIME ZONE 'UTC')::date AS today,
      least(greatest(coalesce(p_days, 30), 1), 365) AS days,
      (SELECT min(day) FROM user_activity_days) AS active_since,
      -- New accounts join the leaderboard by default since this day. Before it,
      -- not being listed doesn't mean someone left.
      date '2026-11-04' AS listed_since
  ), members AS MATERIALIZED (
    SELECT u.*, (u.created_at AT TIME ZONE 'UTC')::date AS joined_on,
      NOT (coalesce(u.is_public, false) AND coalesce(u.leaderboard_opt_in, false))
        AND NOT EXISTS (SELECT 1 FROM leaderboard_blocks b WHERE b.github_id = u.github_id) AS off_board
    FROM users u
  ), recent AS MATERIALIZED (
    SELECT s.* FROM admin_signups() s, t WHERE s.joined_on > t.today - t.days
  ), week AS (
    SELECT date_trunc('week', t.today)::date - 7 * n AS day FROM t, generate_series(0, 11) n
  ), last_week_board AS (
    SELECT user_id, commits = 0 AND prs = 0 AND active_days = 0 AS idle
    FROM leaderboard_snapshots WHERE period = 'week'
      AND captured_on = (SELECT max(captured_on) FROM leaderboard_snapshots WHERE period = 'week')
  )
  SELECT jsonb_build_object(
    'days', t.days,
    'signups', (SELECT count(*) FROM recent),
    'known_source', (SELECT count(source) FROM recent),
    'tracking_since', (SELECT min(created_at) FROM signup_sources),
    'sources', coalesce((
      SELECT jsonb_agg(to_jsonb(g) ORDER BY g.signups DESC, g.source, g.campaign) FROM (
        SELECT source, campaign, count(*) AS signups,
          count(*) FILTER (WHERE set_goal) AS set_goal,
          count(*) FILTER (WHERE could_return) AS could_return,
          count(*) FILTER (WHERE came_back) AS came_back
        FROM recent GROUP BY source, campaign) g), '[]'),
    'members', coalesce((
      SELECT jsonb_agg(to_jsonb(g) ORDER BY g.signups DESC, g.login) FROM (
        SELECT u.id, u.github_login AS login, u.github_id, count(*) AS signups
        FROM recent r JOIN users u ON u.id = r.via_user_id
        GROUP BY u.id ORDER BY count(*) DESC, u.github_login LIMIT 20) g), '[]'),
    'weeks', (
      SELECT jsonb_agg(to_jsonb(g) ORDER BY g.week) FROM (
        SELECT w.day AS week, count(m.id) AS joined,
          count(*) FILTER (WHERE m.seen_onboarding) AS toured,
          count(*) FILTER (WHERE EXISTS (SELECT 1 FROM goals g WHERE g.user_id = m.id
            AND g.created_at < m.created_at + interval '7 days')) AS goal_7d,
          CASE WHEN w.day >= t.listed_since THEN count(*) FILTER (WHERE m.off_board) END AS left_board,
          -- Days 7 to 13 after joining, once they are over for the whole week.
          CASE WHEN w.day >= t.active_since AND w.day + 20 <= t.today THEN
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM user_activity_days a
              WHERE a.user_id = m.id AND a.day BETWEEN m.joined_on + 7 AND m.joined_on + 13))
          END AS back_week_2
        FROM week w LEFT JOIN members m ON m.joined_on BETWEEN w.day AND w.day + 6
        GROUP BY w.day) g),
    -- Only days with a full week of records behind them.
    'active', coalesce((
      SELECT jsonb_agg(jsonb_build_object('day', d.day, 'active_7d', (
          SELECT count(DISTINCT a.user_id) FROM user_activity_days a
          WHERE a.day BETWEEN d.day - 6 AND d.day)) ORDER BY d.day)
      FROM (SELECT t.today - n AS day FROM generate_series(0, 29) n) d
      WHERE d.day - 6 >= t.active_since), '[]'),
    'active_since', t.active_since,
    'digest', (
      SELECT jsonb_build_object(
        'reachable', count(*) FILTER (WHERE m.email IS NOT NULL AND m.weekly_digest_opt_in),
        'no_email', count(*) FILTER (WHERE m.email IS NULL),
        'off', count(*) FILTER (WHERE m.email IS NOT NULL AND m.weekly_digest_opt_in IS NOT TRUE),
        'got_one_7d', count(*) FILTER (WHERE m.last_digest_sent_at >= now() - interval '7 days'),
        -- Members with no activity in the week are skipped on purpose.
        'overdue', count(*) FILTER (WHERE m.email IS NOT NULL AND m.weekly_digest_opt_in
          AND m.created_at < now() - interval '8 days'
          AND coalesce(m.last_digest_sent_at < now() - interval '8 days', true)
          AND NOT coalesce(b.idle, false)),
        'last_sent_at', max(m.last_digest_sent_at))
      FROM members m LEFT JOIN last_week_board b ON b.user_id = m.id),
    'deleted_in_period', (SELECT count(*) FROM account_deletions WHERE deleted_on > t.today - t.days),
    'left_board_total', (SELECT count(*) FROM members WHERE off_board AND joined_on >= t.listed_since),
    'countries', coalesce((
      SELECT jsonb_agg(to_jsonb(g) ORDER BY g.users DESC, g.country) FROM (
        SELECT country, count(*) AS users,
          count(*) FILTER (WHERE joined_on > t.today - 30) AS new_30d
        FROM members GROUP BY country) g), '[]'),
    'features', (
      SELECT jsonb_agg(jsonb_build_object('name', f.name, 'users', f.users) ORDER BY f.users DESC, f.name)
      FROM (VALUES
        ('goals', (SELECT count(DISTINCT user_id) FROM goals)),
        ('linked_accounts', (SELECT count(DISTINCT user_id) FROM user_github_accounts)),
        ('pinned_repos', (SELECT count(*) FROM members WHERE cardinality(pinned_repos) > 0)),
        ('discord', (SELECT count(*) FROM members WHERE discord_webhook_url IS NOT NULL)),
        ('wakatime', (SELECT count(*) FROM members WHERE wakatime_api_key_encrypted IS NOT NULL)),
        ('jira', (SELECT count(*) FROM jira_credentials)),
        ('webhooks', (SELECT count(DISTINCT user_id) FROM webhook_configs)),
        ('insights', (SELECT count(*) FROM members m WHERE m.last_ai_summary_at IS NOT NULL
          OR EXISTS (SELECT 1 FROM ai_insights i WHERE i.user_id = m.id))),
        ('resume', (SELECT count(DISTINCT user_id) FROM cv_analyses))
      ) f(name, users))
  ) FROM t;
$$;

-- Every short link with its results. Sign-ups are accounts that still exist.
CREATE OR REPLACE FUNCTION admin_link_rows()
RETURNS TABLE (
  code text, name text, destination text, source text, medium text, campaign text,
  note text, created_by_login text, created_at timestamptz, archived_at timestamptz,
  clicks bigint, clicks_7d bigint, last_click_on date,
  signups bigint, could_return bigint, came_back bigint
) LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT l.code, l.name, l.destination, l.source, l.medium, l.campaign, l.note,
    l.created_by_login, l.created_at, l.archived_at,
    coalesce(c.clicks, 0), coalesce(c.clicks_7d, 0), c.last_click_on,
    coalesce(s.signups, 0), coalesce(s.could_return, 0), coalesce(s.came_back, 0)
  FROM campaign_links l
  LEFT JOIN (
    SELECT k.code, sum(k.clicks) AS clicks, max(k.day) AS last_click_on,
      sum(k.clicks) FILTER (WHERE k.day > (now() AT TIME ZONE 'UTC')::date - 7) AS clicks_7d
    FROM campaign_clicks k GROUP BY k.code
  ) c ON c.code = l.code
  LEFT JOIN (
    SELECT a.link_code, count(*) AS signups,
      count(*) FILTER (WHERE a.could_return) AS could_return,
      count(*) FILTER (WHERE a.came_back) AS came_back
    FROM admin_signups() a WHERE a.link_code IS NOT NULL GROUP BY a.link_code
  ) s ON s.link_code = l.code;
$$;

CREATE OR REPLACE FUNCTION admin_list_links()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(r)
    ORDER BY r.archived_at IS NOT NULL, r.created_at DESC, r.code), '[]')
  FROM admin_link_rows() r;
$$;

-- Creating and archiving a link are logged with the change, like hiding.
CREATE OR REPLACE FUNCTION admin_create_link(p jsonb, p_actor_id text, p_actor_login text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  INSERT INTO campaign_links(code, name, destination, source, medium, campaign, note,
      created_by, created_by_login)
    VALUES (p->>'code', p->>'name', p->>'destination', p->>'source', p->>'medium',
      p->>'campaign', p->>'note', p_actor_id, p_actor_login)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'taken'); END IF;
  INSERT INTO admin_actions(actor_id, actor_login, action, reason)
    VALUES (p_actor_id, p_actor_login, 'link_create',
      format('/go/%s to %s', p->>'code', p->>'destination'));
  RETURN jsonb_build_object('ok', true, 'link',
    (SELECT to_jsonb(r) FROM admin_link_rows() r WHERE r.code = p->>'code'));
END;
$$;

-- NULL for an unknown code. Nothing is logged when nothing changes.
CREATE OR REPLACE FUNCTION admin_archive_link(
  p_code text, p_archived boolean, p_actor_id text, p_actor_login text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE goes_to text;
BEGIN
  UPDATE campaign_links l SET archived_at = CASE WHEN p_archived THEN now() END
    WHERE l.code = p_code AND (l.archived_at IS NOT NULL) IS DISTINCT FROM p_archived
    RETURNING l.destination INTO goes_to;
  IF FOUND THEN
    INSERT INTO admin_actions(actor_id, actor_login, action, reason)
      VALUES (p_actor_id, p_actor_login,
        CASE WHEN p_archived THEN 'link_archive' ELSE 'link_restore' END,
        format('/go/%s to %s', p_code, goes_to));
  END IF;
  RETURN (SELECT to_jsonb(r) FROM admin_link_rows() r WHERE r.code = p_code);
END;
$$;

-- As in the admin panel migration, plus where the player came from.
DROP FUNCTION IF EXISTS admin_player_rows();
CREATE FUNCTION admin_player_rows()
RETURNS TABLE (
  id text, github_id text, login text, joined_at timestamptz, country text,
  is_sponsor boolean, has_email boolean, is_public boolean, status text,
  rank integer, score integer, tier text, streak integer, commits integer,
  prs integer, reviews integer, active_days integer, repos integer,
  stats_on date, level integer, xp bigint, commits_30d integer, prs_30d integer,
  reviews_30d integer, active_days_30d integer, commits_per_day integer, flags text[],
  source text, campaign text, via_login text
) LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT u.id, u.github_id, u.github_login, u.created_at, u.country,
    coalesce(u.is_sponsor, false), u.email IS NOT NULL, coalesce(u.is_public, false),
    CASE WHEN b.github_id IS NOT NULL THEN 'hidden'
      WHEN u.is_public AND u.leaderboard_opt_in THEN 'listed'
      ELSE 'opted_out' END,
    CASE WHEN b.github_id IS NULL AND u.is_public AND u.leaderboard_opt_in THEN s.rank END,
    s.score_v2, s.tier, s.streak, s.commits, s.prs, s.reviews, s.active_days, s.repos,
    s.captured_on, p.level, p.xp,
    m.commits, m.prs, m.reviews, m.active_days,
    m.commits / nullif(m.active_days, 0),
    admin_player_flags(m.commits, m.prs, m.reviews, m.active_days),
    o.source, o.campaign, v.github_login
  FROM users u
  LEFT JOIN leaderboard_blocks b ON b.github_id = u.github_id
  LEFT JOIN user_progress p ON p.user_id = u.id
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
    ORDER BY ls.captured_on DESC LIMIT 1
  ) m ON true;
$$;

-- The Players table again, with a filter and a list for the source.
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
      AND (p->>'source' IS NULL OR r.source = p->>'source')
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
      SELECT jsonb_agg(DISTINCT u.country) FROM users u WHERE u.country IS NOT NULL), '[]'),
    'sources', coalesce((
      SELECT jsonb_agg(DISTINCT s.source) FROM signup_sources s WHERE s.source IS NOT NULL), '[]')
  );
$$;

DO $$
DECLARE signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'delete_app_user(text,text)', 'record_signup_source(text,jsonb)',
    'open_campaign_link(text,boolean)', 'record_activity_day(text)',
    'admin_signups()', 'admin_growth(integer)', 'admin_link_rows()', 'admin_list_links()',
    'admin_create_link(jsonb,text,text)', 'admin_archive_link(text,boolean,text,text)',
    'admin_player_rows()', 'admin_list_players(jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', signature);
  END LOOP;
END;
$$;

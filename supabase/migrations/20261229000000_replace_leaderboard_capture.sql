-- Replace a day's capture in one transaction, including periods with no players.
create or replace function public.replace_leaderboard_capture(p_captured_on date, p_rows jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if p_captured_on is null or p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'A capture date and row array are required';
  end if;
  perform pg_advisory_xact_lock(184728, p_captured_on - date '2000-01-01');
  delete from public.leaderboard_snapshots where captured_on = p_captured_on;
  insert into public.leaderboard_snapshots
    (user_id, period, captured_on, rank, score_v2, tier, streak, commits, prs, reviews, active_days, repos)
  select r.user_id, r.period, p_captured_on, r.rank, r.score_v2, r.tier,
    r.streak, r.commits, r.prs, r.reviews, r.active_days, r.repos
  from jsonb_to_recordset(p_rows) as r(user_id text, period text, rank integer,
    score_v2 integer, tier text, streak integer, commits integer, prs integer,
    reviews integer, active_days integer, repos integer);
end;
$$;
revoke all on function public.replace_leaderboard_capture(date, jsonb) from public, anon, authenticated;
grant execute on function public.replace_leaderboard_capture(date, jsonb) to service_role;

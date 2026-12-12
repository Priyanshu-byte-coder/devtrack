-- Open-source contributions: merged PRs into public 1,000+ star repos not owned by the user.
--
-- Additive only, idempotent, RLS enabled with browser roles revoked
-- (server-side access through the service role only).

CREATE TABLE IF NOT EXISTS open_source_contributions (
  user_id         text not null references users(id) on delete cascade,
  owner           text not null,
  owner_type      text not null check (owner_type in ('Organization', 'User')),
  repo            text not null,
  stars           integer not null check (stars >= 1000),
  merged_prs      integer not null check (merged_prs > 0),
  first_merged_at timestamptz not null,
  last_merged_at  timestamptz not null,
  synced_at       timestamptz not null default now(),
  primary key (user_id, repo)
);

CREATE INDEX IF NOT EXISTS open_source_contributions_user_stars
  ON open_source_contributions(user_id, stars desc);

ALTER TABLE open_source_contributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE open_source_contributions FROM anon, authenticated;

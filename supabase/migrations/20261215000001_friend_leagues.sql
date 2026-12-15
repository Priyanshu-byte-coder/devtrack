-- Friend leagues: private leaderboards for small invite-only groups.
-- Invite tokens are stored only as SHA-256 hashes; rotating a league's
-- invite overwrites the hash, which revokes the old link immediately.

CREATE TABLE IF NOT EXISTS leagues (
  id                text primary key default gen_random_uuid()::text,
  name              text not null check (char_length(name) between 1 and 60),
  owner_id          text not null references users(id) on delete cascade,
  invite_token_hash text unique,
  created_at        timestamptz not null default now()
);

CREATE TABLE IF NOT EXISTS league_members (
  league_id text not null references leagues(id) on delete cascade,
  user_id   text not null references users(id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

CREATE INDEX IF NOT EXISTS league_members_user ON league_members(user_id);

ALTER TABLE leagues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE leagues FROM anon, authenticated;
GRANT ALL ON TABLE leagues TO service_role;

ALTER TABLE league_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE league_members FROM anon, authenticated;
GRANT ALL ON TABLE league_members TO service_role;

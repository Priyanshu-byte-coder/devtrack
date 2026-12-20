-- GitLab credentials: one GitLab.com personal access token per user, so GitLab
-- push activity can be shown next to GitHub commits in the contribution charts.
--
-- Additive only, idempotent, RLS enabled with browser roles revoked
-- (server-side access through the service role only). The token is stored
-- encrypted with encryptToken, like jira_credentials.

CREATE TABLE IF NOT EXISTS gitlab_credentials (
  user_id          text primary key references users(id) on delete cascade,
  gitlab_user_id   bigint not null,
  gitlab_username  text not null,
  access_token     text not null,
  token_iv         text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

ALTER TABLE gitlab_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE gitlab_credentials FROM anon, authenticated;

-- Connected GitLab.com account for the contribution heatmap (#5148).
-- The personal access token is stored AES-256-GCM encrypted (api_token +
-- token_iv), following jira_credentials; plaintext never reaches the DB.
CREATE TABLE IF NOT EXISTS public.gitlab_credentials (
  id              text primary key default gen_random_uuid()::text,
  user_id         text not null unique references public.users(id) on delete cascade,
  gitlab_username text not null,
  api_token       text not null,
  token_iv        text not null,
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

ALTER TABLE public.gitlab_credentials ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.gitlab_credentials FROM anon, authenticated;

GRANT ALL ON TABLE public.gitlab_credentials TO service_role;

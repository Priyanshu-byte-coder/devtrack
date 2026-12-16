-- Thumbs up/down ratings on AI output. No output text is stored.
--
-- Additive only, idempotent, RLS enabled with browser roles revoked
-- (server-side access through the service role only).

CREATE TABLE IF NOT EXISTS ai_feedback (
  user_id    text not null references users(id) on delete cascade,
  feature    text not null check (feature in ('ai_mentor_summary')),
  output_key text not null,
  rating     text not null check (rating in ('up', 'down')),
  reason     text check (reason in ('inaccurate', 'too_generic', 'wrong_numbers', 'other')),
  source     text not null check (source in ('ai', 'fallback')),
  model      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, feature, output_key)
);

ALTER TABLE ai_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_feedback FROM anon, authenticated;

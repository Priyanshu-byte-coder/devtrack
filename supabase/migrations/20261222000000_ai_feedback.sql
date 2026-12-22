-- "Was this helpful?" feedback on AI outputs (#4378), starting with the
-- AI Mentor weekly summary.
--
-- One rating per user per output: output_key identifies the rated output
-- (e.g. the summary's week/day identifier) without storing the output text
-- itself, and the unique constraint on (user_id, feature, output_key) lets
-- the API upsert so re-rating updates the row instead of duplicating it.
-- source records whether the output came from the AI provider ('ai') or a
-- deterministic fallback ('fallback'); model is the provider model name when
-- known. reason is only set for not-helpful ratings.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  feature    text        NOT NULL CHECK (feature IN ('ai_mentor')),
  output_key text        NOT NULL,
  helpful    boolean     NOT NULL,
  reason     text        CHECK (
               reason IS NULL
               OR reason IN ('inaccurate', 'too_generic', 'wrong_numbers', 'other')
             ),
  source     text        NOT NULL CHECK (source IN ('ai', 'fallback')),
  model      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_feedback_reason_only_when_not_helpful
    CHECK (helpful = false OR reason IS NULL),
  CONSTRAINT ai_feedback_user_feature_output_unique
    UNIQUE (user_id, feature, output_key)
);

-- Same access pattern as sibling tables: row level security on, no direct
-- anon/authenticated access. All reads/writes go through the API route,
-- which uses the service role and scopes every row to the signed-in user.
ALTER TABLE public.ai_feedback ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ai_feedback FROM anon, authenticated;

GRANT ALL ON TABLE public.ai_feedback TO service_role;

-- Add opt-in GitHub auto-sync to long-term milestones.
--   auto_sync: when true, /api/milestones/sync may update current_value from
--              GitHub activity for commits/streak/projects milestones. Custom
--              milestones stay manual and should keep this false.
--   last_synced_at: when the last successful auto-sync update was written.
-- Safe to run more than once.

ALTER TABLE public.milestones
  ADD COLUMN IF NOT EXISTS auto_sync boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;

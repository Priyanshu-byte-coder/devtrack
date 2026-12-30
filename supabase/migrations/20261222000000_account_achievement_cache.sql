-- A failed legacy sync could relabel another account's badges. The old
-- login cannot establish ownership, so let the next sync rebuild the cache.
ALTER TABLE public.user_github_achievements
  ADD COLUMN IF NOT EXISTS github_id text,
  ADD COLUMN IF NOT EXISTS linked_account_id text
    REFERENCES public.user_github_accounts(id) ON DELETE CASCADE;

-- Primary accounts live in users and have no linked_account_id. For linked
-- accounts the FK also rejects writes from syncs still running after unlink.
DELETE FROM public.user_github_achievements WHERE github_id IS NULL;

ALTER TABLE public.user_github_achievements
  ALTER COLUMN github_id SET NOT NULL,
  DROP CONSTRAINT IF EXISTS user_github_achievements_pkey,
  ADD PRIMARY KEY (user_id, github_id);

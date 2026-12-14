ALTER TABLE public.user_github_achievements
  ADD COLUMN IF NOT EXISTS github_id text,
  ADD COLUMN IF NOT EXISTS linked_account_id text;

-- The old failure path could save the previous account's badges under a new
-- login. No legacy row has a verified GitHub identity, even if its login
-- matches the primary account today. These rows are rebuilt on the next sync.
DELETE FROM public.user_github_achievements WHERE github_id IS NULL;

ALTER TABLE public.user_github_achievements
  ALTER COLUMN github_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_github_achievements_account_pkey'
      AND conrelid = 'public.user_github_achievements'::regclass
  ) THEN
    ALTER TABLE public.user_github_accounts
      ADD CONSTRAINT user_github_accounts_link_identity_key
      UNIQUE (user_id, github_id, id);

    -- A nullable link leaves primary rows on the existing users(id) cascade.
    -- Linked rows bind to the exact link, so an in-flight job cannot recreate
    -- their cache after unlinking or after creating a replacement link.
    ALTER TABLE public.user_github_achievements
      DROP CONSTRAINT user_github_achievements_pkey,
      ADD CONSTRAINT user_github_achievements_account_pkey
        PRIMARY KEY (user_id, github_id),
      ADD CONSTRAINT user_github_achievements_linked_account_fkey
        FOREIGN KEY (user_id, github_id, linked_account_id)
        REFERENCES public.user_github_accounts (user_id, github_id, id)
        ON DELETE CASCADE;
  END IF;
END $$;

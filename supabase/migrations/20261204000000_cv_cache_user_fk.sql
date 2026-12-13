-- The AI Resume cache tables (cv_analyses, cv_generated_content) reference
-- users(id) ON DELETE CASCADE, but the CV routes wrote the GitHub id into
-- user_id. users.id is a UUID, so every cache write failed the foreign key and
-- nothing was ever cached. The routes now write users.id.
--
-- Rows from before the foreign key are keyed by GitHub id. They are 24-hour
-- caches, so rather than remap them we drop every row that doesn't point at a
-- real users.id. That also removes rows left behind by accounts deleted
-- before the cascade existed. Then the constraint is validated (or added
-- where it is missing), so account deletion cascades to every row.
--
-- Safe to run more than once.
DELETE FROM public.cv_analyses c
WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id::text = c.user_id);

DELETE FROM public.cv_generated_content c
WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id::text = c.user_id);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cv_analyses', 'cv_generated_content'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = t || '_user_id_fkey'
        AND conrelid = ('public.' || t)::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I VALIDATE CONSTRAINT %I',
        t, t || '_user_id_fkey'
      );
    ELSE
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE',
        t, t || '_user_id_fkey'
      );
    END IF;
  END LOOP;
END $$;

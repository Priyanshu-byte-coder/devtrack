-- Enable "opensource" public widget by default (opt-out) and backfill existing users.

ALTER TABLE users
  ALTER COLUMN public_widgets SET DEFAULT '["streak","contributions","opensource"]'::jsonb;

UPDATE users
  SET public_widgets = public_widgets || '["opensource"]'::jsonb
  WHERE public_widgets IS NOT NULL
    AND NOT (public_widgets ? 'opensource');

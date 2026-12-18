-- Make visibility of the Hall of Fame's open-source row configurable.
-- Existing members keep it visible unless they explicitly turn it off.
ALTER TABLE users
  ALTER COLUMN public_widgets
  SET DEFAULT '["streak", "contributions", "opensource"]'::jsonb;

UPDATE users
SET public_widgets = public_widgets || '["opensource"]'::jsonb
WHERE jsonb_typeof(public_widgets) = 'array'
  AND NOT (public_widgets ? 'opensource');

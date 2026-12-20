-- Where a player's place (country, region, city, college) came from.
--   'github': filled from their public GitHub profile (location, company,
--             bio) when they signed in. Refreshed on each sign-in, so it
--             follows their profile, and cleared if they remove it there.
--   'user':   they saved it in Settings. Sign-in never touches it again.
--   NULL:     nothing filled yet.
-- Safe to run more than once.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS place_source text
  CHECK (place_source IS NULL OR place_source IN ('github', 'user'));

-- Places saved before this column existed were typed in Settings.
UPDATE public.users
  SET place_source = 'user'
  WHERE place_source IS NULL
    AND (country IS NOT NULL OR college IS NOT NULL);

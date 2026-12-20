-- Region, city and college leaderboards. Each player can say where they code
-- from (country, state or province, city) and which college they're at; the
-- leaderboard filters by these and shows the rank a viewer would have there.
-- Settings prefills them from the GitHub profile, and the user confirms them.
-- All optional. Safe to run more than once: each column (and its CHECK) is
-- only added if it's missing.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS country text
  CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS region text
  CHECK (region IS NULL OR char_length(region) BETWEEN 1 AND 80);

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS city text
  CHECK (city IS NULL OR char_length(city) BETWEEN 1 AND 80);

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS college text
  CHECK (college IS NULL OR char_length(college) BETWEEN 1 AND 120);

-- One key per college whatever the case or spacing, so "Nirma University"
-- and "nirma  university" land on the same board. src/lib/places.ts
-- (normalizeCollegeKey) builds the same key.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS college_key text
  GENERATED ALWAYS AS (
    lower(regexp_replace(btrim(college), '\s+', ' ', 'g'))
  ) STORED;

CREATE INDEX IF NOT EXISTS users_leaderboard_place_idx
  ON public.users (country, region, city)
  WHERE leaderboard_opt_in;

CREATE INDEX IF NOT EXISTS users_leaderboard_college_idx
  ON public.users (college_key)
  WHERE leaderboard_opt_in;

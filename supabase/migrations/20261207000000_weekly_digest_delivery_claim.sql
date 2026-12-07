-- Keep an unresolved delivery claimed even if saving the send timestamp fails.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS weekly_digest_claimed_at timestamptz;

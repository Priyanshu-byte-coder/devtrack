-- Atomic reservation lease for POST /api/ai/weekly-summary.
--
-- Separates an in-flight generation lease (ai_summary_lease_token /
-- ai_summary_lease_until) from the durable 24-hour completion timestamp
-- (last_ai_summary_at), so concurrent requests cannot double-call Anthropic
-- and crashed or failed requests do not lock users out for 24 hours.
--
-- Safe to run more than once. Functions use a fixed search_path and are
-- executable by service_role only.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS ai_summary_lease_token uuid,
  ADD COLUMN IF NOT EXISTS ai_summary_lease_until timestamptz;

CREATE OR REPLACE FUNCTION public.claim_weekly_ai_summary(
  p_user_id text,
  p_token uuid,
  p_lease_seconds integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_last timestamptz;
  v_lease_until timestamptz;
  v_now timestamptz := now();
BEGIN
  IF p_token IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds <= 0 THEN
    RAISE EXCEPTION 'Invalid lease claim parameters';
  END IF;

  SELECT last_ai_summary_at, ai_summary_lease_until
    INTO v_last, v_lease_until
    FROM public.users
   WHERE id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_last IS NOT NULL AND v_last > v_now - interval '24 hours' THEN
    RETURN jsonb_build_object(
      'status', 'rate_limited',
      'reset_at', v_last + interval '24 hours'
    );
  END IF;

  IF v_lease_until IS NOT NULL AND v_lease_until > v_now THEN
    RETURN jsonb_build_object(
      'status', 'in_progress',
      'lease_until', v_lease_until
    );
  END IF;

  UPDATE public.users
     SET ai_summary_lease_token = p_token,
         ai_summary_lease_until = v_now + make_interval(secs => p_lease_seconds)
   WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'status', 'claimed',
    'lease_until', v_now + make_interval(secs => p_lease_seconds)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_weekly_ai_summary(
  p_user_id text,
  p_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF p_token IS NULL THEN
    RETURN jsonb_build_object('completed', false);
  END IF;

  UPDATE public.users
     SET last_ai_summary_at = v_now,
         ai_summary_lease_token = NULL,
         ai_summary_lease_until = NULL
   WHERE id = p_user_id
     AND ai_summary_lease_token = p_token;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('completed', false);
  END IF;

  RETURN jsonb_build_object(
    'completed', true,
    'generated_at', v_now,
    'rate_limit_reset', v_now + interval '24 hours'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.release_weekly_ai_summary(
  p_user_id text,
  p_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.users
     SET ai_summary_lease_token = NULL,
         ai_summary_lease_until = NULL
   WHERE id = p_user_id
     AND ai_summary_lease_token = p_token;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_weekly_ai_summary(text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_weekly_ai_summary(text, uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.complete_weekly_ai_summary(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_weekly_ai_summary(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.release_weekly_ai_summary(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_weekly_ai_summary(text, uuid) TO service_role;

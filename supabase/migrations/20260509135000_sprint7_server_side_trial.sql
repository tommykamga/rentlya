-- =====================================================================
-- Sprint 7.5.1 — Server-side Trial (authoritative)
-- هدف: rendre l’essai PRO autoritaire côté serveur via RPC start_trial()
-- Contraintes: ne pas toucher aux quotas properties existants.
-- =====================================================================

ALTER TABLE public.user_plans
  ADD COLUMN IF NOT EXISTS trial_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS trial_used_at timestamptz;

CREATE OR REPLACE FUNCTION public.start_trial(_days integer DEFAULT 14)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _row public.user_plans%ROWTYPE;
  _bounded_days integer;
BEGIN
  IF _uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED');
  END IF;

  _bounded_days := GREATEST(1, LEAST(COALESCE(_days, 14), 30));

  -- Read current state if present.
  SELECT * INTO _row
  FROM public.user_plans up
  WHERE up.user_id = _uid
  LIMIT 1;

  -- If user is already PRO, nothing to do.
  IF _row.user_id IS NOT NULL AND _row.plan = 'pro' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'effective_plan', 'pro',
      'trial_end', _row.trial_end
    );
  END IF;

  -- If trial is already active, keep it.
  IF _row.user_id IS NOT NULL AND _row.trial_end IS NOT NULL AND _row.trial_end > now() THEN
    RETURN jsonb_build_object(
      'ok', true,
      'effective_plan', 'pro',
      'trial_end', _row.trial_end
    );
  END IF;

  -- If trial was already used, refuse.
  IF _row.user_id IS NOT NULL AND _row.trial_used_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TRIAL_ALREADY_USED');
  END IF;

  -- Ensure a row exists and mark trial as started/used.
  INSERT INTO public.user_plans(user_id, plan, trial_end, trial_started_at, trial_used_at)
  VALUES (_uid, 'free', now() + make_interval(days => _bounded_days), now(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET trial_end = EXCLUDED.trial_end,
        trial_started_at = COALESCE(public.user_plans.trial_started_at, EXCLUDED.trial_started_at),
        trial_used_at = COALESCE(public.user_plans.trial_used_at, EXCLUDED.trial_used_at)
  RETURNING * INTO _row;

  RETURN jsonb_build_object(
    'ok', true,
    'effective_plan', 'pro',
    'trial_end', _row.trial_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_trial(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_trial(integer) TO authenticated;


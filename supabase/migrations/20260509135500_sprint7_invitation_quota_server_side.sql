-- =====================================================================
-- Sprint 7.5.2 — Invitation Quota (server-side)
-- Objectif: limiter les abus/spam sur les invitations (plan gratuit).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.enforce_invitation_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _owner uuid;
  _plan text;
  _effective text;
  _pending_count integer;
  _created_24h_count integer;
  _max_pending integer := 5;
  _max_created_24h integer := 10;
BEGIN
  -- Find owner of the entity hosting this invitation
  SELECT e.owner_user_id INTO _owner
  FROM public.entities e
  WHERE e.id = NEW.entity_id;

  IF _owner IS NULL THEN
    RETURN NEW;
  END IF;

  -- Trial should remain limited (anti-abuse). Only paid PRO bypasses limits.
  SELECT up.plan INTO _plan
  FROM public.user_plans up
  WHERE up.user_id = _owner;

  _effective := public.effective_plan(_owner);

  IF COALESCE(_plan, 'free') = 'pro' AND _effective = 'pro' THEN
    RETURN NEW;
  END IF;

  -- Pending invitations per entity
  SELECT COUNT(*) INTO _pending_count
  FROM public.invitations i
  WHERE i.entity_id = NEW.entity_id
    AND i.status = 'pending';

  IF _pending_count >= _max_pending THEN
    RAISE EXCEPTION 'invitation_quota_exceeded: free plan is limited to % pending invitations per entity. Upgrade to PRO.', _max_pending
      USING ERRCODE = 'check_violation';
  END IF;

  -- Invitations created in the last 24 hours per entity
  SELECT COUNT(*) INTO _created_24h_count
  FROM public.invitations i
  WHERE i.entity_id = NEW.entity_id
    AND i.created_at >= (now() - interval '24 hours');

  IF _created_24h_count >= _max_created_24h THEN
    RAISE EXCEPTION 'invitation_quota_exceeded: free plan is limited to % invitations created per entity per 24 hours. Upgrade to PRO.', _max_created_24h
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invitations_quota ON public.invitations;
CREATE TRIGGER trg_invitations_quota
  BEFORE INSERT ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invitation_quota();


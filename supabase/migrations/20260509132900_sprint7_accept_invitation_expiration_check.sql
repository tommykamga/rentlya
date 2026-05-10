-- =====================================================================
-- SPRINT 7.3.1 — accept_invitation expiration check
-- Harden server-side acceptance with expires_at validation.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.accept_invitation(_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _user_id uuid := auth.uid();
  _user_email text;
  _inv record;
BEGIN
  IF _user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_authenticated');
  END IF;

  SELECT email INTO _user_email FROM auth.users WHERE id = _user_id;
  IF _user_email IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_email');
  END IF;

  SELECT * INTO _inv
  FROM public.invitations
  WHERE token = _token
    AND status = 'pending'
    AND expires_at IS NOT NULL
    AND expires_at >= now()
    AND lower(email) = lower(_user_email)
  LIMIT 1;

  IF _inv.id IS NULL THEN
    -- Distinguish expired vs invalid for clean UX.
    IF EXISTS (
      SELECT 1
      FROM public.invitations i
      WHERE i.token = _token
        AND i.status = 'pending'
        AND i.expires_at IS NOT NULL
        AND i.expires_at < now()
    ) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'INVITATION_EXPIRED');
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'invitation_not_found_or_invalid');
  END IF;

  -- Insert membership (idempotent on (entity_id, user_id))
  INSERT INTO public.entity_users (entity_id, user_id, role)
  VALUES (_inv.entity_id, _user_id, _inv.role)
  ON CONFLICT DO NOTHING;

  UPDATE public.invitations
  SET status = 'accepted', accepted_at = now(), accepted_by = _user_id
  WHERE id = _inv.id;

  RETURN jsonb_build_object('ok', true, 'entity_id', _inv.entity_id, 'role', _inv.role);
END;
$$;

REVOKE ALL ON FUNCTION public.accept_invitation(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid) TO authenticated;


-- 1. Remove the broad ALL policy that allowed direct INSERT
DROP POLICY IF EXISTS "entity_users owner manage" ON public.entity_users;

-- 2. Replace with narrower policies: owners can UPDATE and DELETE, but no direct INSERT
CREATE POLICY "entity_users owner update"
ON public.entity_users
FOR UPDATE
TO authenticated
USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role]))
WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role]));

-- Note: existing "Owners can delete entity memberships" policy already covers DELETE.
-- No INSERT policy = no direct inserts allowed from clients.
-- The add_entity_owner() trigger (SECURITY DEFINER) still inserts the owner row at entity creation.

-- 3. Add invitations.accepted_at column if missing
ALTER TABLE public.invitations
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_by uuid;

-- 4. Server-side invitation acceptance function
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
    AND lower(email) = lower(_user_email)
  LIMIT 1;

  IF _inv.id IS NULL THEN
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
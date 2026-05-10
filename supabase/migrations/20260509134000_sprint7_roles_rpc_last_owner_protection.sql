-- =====================================================================
-- SPRINT 7.3.3 — RPC Roles & Last Owner Protection
-- Add owner-only RPCs for:
--  - update_entity_member_role
--  - remove_entity_member
-- with "last owner" protection.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.update_entity_member_role(
  _entity uuid,
  _member_user uuid,
  _new_role public.app_role
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _current_role public.app_role;
  _owner_count integer;
BEGIN
  IF _caller IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED');
  END IF;
  IF _entity IS NULL OR _member_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_INPUT');
  END IF;

  -- Only owners can change roles.
  IF NOT public.has_entity_role(_entity, _caller, ARRAY['owner'::app_role]) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  -- Member must exist in entity.
  SELECT eu.role INTO _current_role
  FROM public.entity_users eu
  WHERE eu.entity_id = _entity AND eu.user_id = _member_user
  LIMIT 1;

  IF _current_role IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'MEMBER_NOT_FOUND');
  END IF;

  -- Prevent downgrading the last owner.
  IF _current_role = 'owner'::app_role AND _new_role <> 'owner'::app_role THEN
    SELECT COUNT(*) INTO _owner_count
    FROM public.entity_users eu
    WHERE eu.entity_id = _entity AND eu.role = 'owner'::app_role;
    IF _owner_count <= 1 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'LAST_OWNER_PROTECTED');
    END IF;
  END IF;

  UPDATE public.entity_users
  SET role = _new_role
  WHERE entity_id = _entity AND user_id = _member_user;

  RETURN jsonb_build_object('ok', true);
END;
$$;


CREATE OR REPLACE FUNCTION public.remove_entity_member(
  _entity uuid,
  _member_user uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _current_role public.app_role;
  _owner_count integer;
BEGIN
  IF _caller IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED');
  END IF;
  IF _entity IS NULL OR _member_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_INPUT');
  END IF;

  -- Only owners can remove members.
  IF NOT public.has_entity_role(_entity, _caller, ARRAY['owner'::app_role]) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  -- Member must exist in entity.
  SELECT eu.role INTO _current_role
  FROM public.entity_users eu
  WHERE eu.entity_id = _entity AND eu.user_id = _member_user
  LIMIT 1;

  IF _current_role IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'MEMBER_NOT_FOUND');
  END IF;

  -- Prevent removing the last owner.
  IF _current_role = 'owner'::app_role THEN
    SELECT COUNT(*) INTO _owner_count
    FROM public.entity_users eu
    WHERE eu.entity_id = _entity AND eu.role = 'owner'::app_role;
    IF _owner_count <= 1 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'LAST_OWNER_PROTECTED');
    END IF;
  END IF;

  DELETE FROM public.entity_users
  WHERE entity_id = _entity AND user_id = _member_user;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.update_entity_member_role(uuid, uuid, public.app_role) FROM public;
REVOKE ALL ON FUNCTION public.remove_entity_member(uuid, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.update_entity_member_role(uuid, uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_entity_member(uuid, uuid) TO authenticated;


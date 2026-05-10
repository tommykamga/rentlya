-- =====================================================================
-- Sprint 7.5.3 — Entities & Documents quotas (server-side)
-- Objectif: maîtriser coût/abus/stocks via quotas freemium côté DB.
-- Notes:
-- - Paid PRO bypasses limits.
-- - Trial remains limited (anti-abuse).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Entities quota: free/trial max 2 active (non archivées) par owner
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_entity_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _owner uuid;
  _plan text;
  _effective text;
  _count integer;
  _max integer := 2;
BEGIN
  _owner := NEW.owner_user_id;
  IF _owner IS NULL THEN
    RETURN NEW;
  END IF;

  -- Paid PRO bypasses limits. (Trial remains limited.)
  SELECT up.plan INTO _plan
  FROM public.user_plans up
  WHERE up.user_id = _owner;

  _effective := public.effective_plan(_owner);
  IF COALESCE(_plan, 'free') = 'pro' AND _effective = 'pro' THEN
    RETURN NEW;
  END IF;

  -- Count active entities for this owner (exclude archived)
  SELECT COUNT(*) INTO _count
  FROM public.entities e
  WHERE e.owner_user_id = _owner
    AND e.archived_at IS NULL;

  IF _count >= _max THEN
    RAISE EXCEPTION 'entity_quota_exceeded: free plan is limited to % active entities. Upgrade to PRO.', _max
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_entities_quota ON public.entities;
CREATE TRIGGER trg_entities_quota
  BEFORE INSERT ON public.entities
  FOR EACH ROW EXECUTE FUNCTION public.enforce_entity_quota();

-- ---------------------------------------------------------------------
-- Documents quota: free/trial max 25 active documents (deleted_at IS NULL)
-- per entity
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_document_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _owner uuid;
  _plan text;
  _effective text;
  _count integer;
  _max integer := 25;
BEGIN
  SELECT e.owner_user_id INTO _owner
  FROM public.entities e
  WHERE e.id = NEW.entity_id;

  IF _owner IS NULL THEN
    RETURN NEW;
  END IF;

  -- Paid PRO bypasses limits. (Trial remains limited.)
  SELECT up.plan INTO _plan
  FROM public.user_plans up
  WHERE up.user_id = _owner;

  _effective := public.effective_plan(_owner);
  IF COALESCE(_plan, 'free') = 'pro' AND _effective = 'pro' THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO _count
  FROM public.documents d
  WHERE d.entity_id = NEW.entity_id
    AND d.deleted_at IS NULL;

  IF _count >= _max THEN
    RAISE EXCEPTION 'document_quota_exceeded: free plan is limited to % active documents per entity. Upgrade to PRO.', _max
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_documents_quota ON public.documents;
CREATE TRIGGER trg_documents_quota
  BEFORE INSERT ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_quota();


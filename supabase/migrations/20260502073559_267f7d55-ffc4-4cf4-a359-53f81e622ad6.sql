-- =====================================================================
-- SPRINT 2 — Lock down financial RPCs
-- =====================================================================

CREATE OR REPLACE FUNCTION public.receipt_paid_amount(_receipt uuid)
RETURNS numeric
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _entity uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 0;
  END IF;
  SELECT entity_id INTO _entity FROM public.receipts WHERE id = _receipt;
  IF _entity IS NULL THEN
    RETURN 0;
  END IF;
  IF NOT public.is_entity_member(_entity, auth.uid()) THEN
    RETURN 0;
  END IF;
  RETURN COALESCE((SELECT SUM(amount) FROM public.payments WHERE receipt_id = _receipt), 0)::numeric;
END;
$$;

CREATE OR REPLACE FUNCTION public.tenant_reliability_score(_tenant uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _entity uuid;
  total_count integer;
  on_time_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 0;
  END IF;
  SELECT entity_id INTO _entity FROM public.tenants WHERE id = _tenant;
  IF _entity IS NULL THEN
    RETURN 0;
  END IF;
  IF NOT public.is_entity_member(_entity, auth.uid()) THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*) INTO total_count
  FROM public.receipts r
  WHERE r.tenant_id = _tenant
    AND r.period_start >= (CURRENT_DATE - INTERVAL '12 months')
    AND r.type IN ('receipt', 'notice');

  IF total_count = 0 THEN
    RETURN 100;
  END IF;

  SELECT COUNT(*) INTO on_time_count
  FROM public.receipts r
  WHERE r.tenant_id = _tenant
    AND r.period_start >= (CURRENT_DATE - INTERVAL '12 months')
    AND r.status = 'paid'
    AND public.receipt_paid_amount(r.id) >= r.amount;

  RETURN GREATEST(0, LEAST(100, ROUND((on_time_count::numeric / total_count::numeric) * 100)::integer));
END;
$$;

REVOKE ALL ON FUNCTION public.receipt_paid_amount(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tenant_reliability_score(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receipt_paid_amount(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_reliability_score(uuid) TO authenticated;

-- =====================================================================
-- SPRINT 3 — Invitation role cap
-- =====================================================================

DROP POLICY IF EXISTS "invitations owner manage" ON public.invitations;

-- Owners: full management, can invite any role (including owner)
CREATE POLICY "invitations owner full"
ON public.invitations
FOR ALL
TO authenticated
USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role]))
WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role]));

-- Managers: can manage invitations but cannot grant owner role
CREATE POLICY "invitations manager limited"
ON public.invitations
FOR ALL
TO authenticated
USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['manager'::app_role]))
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['manager'::app_role])
  AND role <> 'owner'::app_role
);

-- =====================================================================
-- SPRINT 4 — Cross-entity FK integrity triggers
-- =====================================================================

CREATE OR REPLACE FUNCTION public.assert_same_entity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _e uuid;
BEGIN
  IF TG_TABLE_NAME = 'leases' THEN
    IF NEW.tenant_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.tenants WHERE id = NEW.tenant_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: tenant_id belongs to a different entity';
      END IF;
    END IF;
    IF NEW.property_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.properties WHERE id = NEW.property_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: property_id belongs to a different entity';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME IN ('payments', 'receipts') THEN
    IF NEW.lease_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.leases WHERE id = NEW.lease_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: lease_id belongs to a different entity';
      END IF;
    END IF;
    IF NEW.tenant_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.tenants WHERE id = NEW.tenant_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: tenant_id belongs to a different entity';
      END IF;
    END IF;
    IF NEW.property_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.properties WHERE id = NEW.property_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: property_id belongs to a different entity';
      END IF;
    END IF;
    IF TG_TABLE_NAME = 'payments' AND NEW.receipt_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.receipts WHERE id = NEW.receipt_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: receipt_id belongs to a different entity';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'documents' THEN
    IF NEW.property_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.properties WHERE id = NEW.property_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: property_id belongs to a different entity';
      END IF;
    END IF;
    IF NEW.tenant_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.tenants WHERE id = NEW.tenant_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: tenant_id belongs to a different entity';
      END IF;
    END IF;
    IF NEW.lease_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.leases WHERE id = NEW.lease_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: lease_id belongs to a different entity';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME IN ('repayment_plans', 'formal_notices') THEN
    IF NEW.tenant_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.tenants WHERE id = NEW.tenant_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: tenant_id belongs to a different entity';
      END IF;
    END IF;
    IF NEW.lease_id IS NOT NULL THEN
      SELECT entity_id INTO _e FROM public.leases WHERE id = NEW.lease_id;
      IF _e IS DISTINCT FROM NEW.entity_id THEN
        RAISE EXCEPTION 'cross_entity_violation: lease_id belongs to a different entity';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leases_same_entity ON public.leases;
CREATE TRIGGER trg_leases_same_entity
  BEFORE INSERT OR UPDATE ON public.leases
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_entity();

DROP TRIGGER IF EXISTS trg_payments_same_entity ON public.payments;
CREATE TRIGGER trg_payments_same_entity
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_entity();

DROP TRIGGER IF EXISTS trg_receipts_same_entity ON public.receipts;
CREATE TRIGGER trg_receipts_same_entity
  BEFORE INSERT OR UPDATE ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_entity();

DROP TRIGGER IF EXISTS trg_documents_same_entity ON public.documents;
CREATE TRIGGER trg_documents_same_entity
  BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_entity();

DROP TRIGGER IF EXISTS trg_repayment_plans_same_entity ON public.repayment_plans;
CREATE TRIGGER trg_repayment_plans_same_entity
  BEFORE INSERT OR UPDATE ON public.repayment_plans
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_entity();

DROP TRIGGER IF EXISTS trg_formal_notices_same_entity ON public.formal_notices;
CREATE TRIGGER trg_formal_notices_same_entity
  BEFORE INSERT OR UPDATE ON public.formal_notices
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_entity();

-- =====================================================================
-- SPRINT 5 — Server-side billing
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.user_plans (
  user_id uuid PRIMARY KEY,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro')),
  trial_end timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_plans self read" ON public.user_plans;
CREATE POLICY "user_plans self read"
ON public.user_plans
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

-- No INSERT/UPDATE/DELETE policies → only service_role can write.

DROP TRIGGER IF EXISTS trg_user_plans_updated_at ON public.user_plans;
CREATE TRIGGER trg_user_plans_updated_at
  BEFORE UPDATE ON public.user_plans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Effective plan helper (considers trial)
CREATE OR REPLACE FUNCTION public.effective_plan(_user uuid)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN up.plan = 'pro' THEN 'pro'
    WHEN up.trial_end IS NOT NULL AND up.trial_end > now() THEN 'pro'
    ELSE 'free'
  END
  FROM public.user_plans up
  WHERE up.user_id = _user
  UNION ALL
  SELECT 'free'
  WHERE NOT EXISTS (SELECT 1 FROM public.user_plans WHERE user_id = _user)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.effective_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.effective_plan(uuid) TO authenticated;

-- Property quota enforcement (free = 2 max)
CREATE OR REPLACE FUNCTION public.enforce_property_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _owner uuid;
  _plan text;
  _count integer;
BEGIN
  -- Find owner of the entity hosting this property
  SELECT owner_user_id INTO _owner FROM public.entities WHERE id = NEW.entity_id;
  IF _owner IS NULL THEN
    RETURN NEW;
  END IF;

  _plan := public.effective_plan(_owner);
  IF _plan = 'pro' THEN
    RETURN NEW;
  END IF;

  -- Free plan: count properties across ALL entities owned by this user
  SELECT COUNT(*) INTO _count
  FROM public.properties p
  JOIN public.entities e ON e.id = p.entity_id
  WHERE e.owner_user_id = _owner;

  IF _count >= 2 THEN
    RAISE EXCEPTION 'plan_quota_exceeded: free plan is limited to 2 properties. Upgrade to PRO.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_properties_quota ON public.properties;
CREATE TRIGGER trg_properties_quota
  BEFORE INSERT ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.enforce_property_quota();

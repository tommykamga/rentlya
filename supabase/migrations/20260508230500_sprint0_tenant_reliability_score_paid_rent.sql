-- =====================================================================
-- SPRINT 0 — Tenant reliability score must follow rent doctrine
-- =====================================================================
--
-- The reliability score should reflect whether the RENT (rent sources) was
-- paid on time, not whether any payment (deposit/fees/etc.) was linked to the
-- receipt. We therefore use `receipt_paid_rent_amount`.
--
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
    AND public.receipt_paid_rent_amount(r.id) >= r.amount;

  RETURN GREATEST(0, LEAST(100, ROUND((on_time_count::numeric / total_count::numeric) * 100)::integer));
END;
$$;

REVOKE ALL ON FUNCTION public.tenant_reliability_score(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tenant_reliability_score(uuid) TO authenticated;


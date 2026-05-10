-- =====================================================================
-- SPRINT 0 — Financial safety: paidAmount must not lie
-- =====================================================================
--
-- Problem:
--   `receipt_paid_amount(_receipt)` historically summed ALL payments linked to
--   a receipt via payments.receipt_id. This can incorrectly mark a rent receipt
--   as paid when the only linked payments are deposits / fees / other categories.
--
-- Fix:
--   Introduce a strict function that sums ONLY rent-relevant sources:
--     - category = 'rent'
--     - category = 'aid' (housing aid paid to landlord when explicitly recorded)
--
--   This function is intentionally additive (no breaking change): the legacy
--   function stays untouched for backward compatibility.
--
-- Usage:
--   Frontend + Edge Functions must use `receipt_paid_rent_amount` for all
--   "paid / remaining / receipt issuance" decisions.
--
CREATE OR REPLACE FUNCTION public.receipt_paid_rent_amount(_receipt uuid)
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

  RETURN COALESCE(
    (
      SELECT SUM(amount)
      FROM public.payments
      WHERE receipt_id = _receipt
        AND category IN ('rent'::public.payment_category, 'aid'::public.payment_category)
    ),
    0
  )::numeric;
END;
$$;

REVOKE ALL ON FUNCTION public.receipt_paid_rent_amount(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receipt_paid_rent_amount(uuid) TO authenticated;


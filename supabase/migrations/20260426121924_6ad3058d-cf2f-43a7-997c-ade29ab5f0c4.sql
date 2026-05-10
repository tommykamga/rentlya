-- 1. Lier paiements aux quittances/avis
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES public.receipts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payments_receipt_id ON public.payments(receipt_id);

-- 2. Jour d'échéance par bail (défaut: 5 du mois)
ALTER TABLE public.leases
  ADD COLUMN IF NOT EXISTS due_day smallint NOT NULL DEFAULT 5
  CHECK (due_day BETWEEN 1 AND 28);

-- 3. Empêcher les doublons d'avis/quittances pour un même mois et bail
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipts_lease_period_type
  ON public.receipts(lease_id, period_start, type)
  WHERE lease_id IS NOT NULL;

-- 4. Fonction: total payé pour une quittance
CREATE OR REPLACE FUNCTION public.receipt_paid_amount(_receipt uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(amount), 0)::numeric
  FROM public.payments
  WHERE receipt_id = _receipt;
$$;

-- 5. Fonction: score de fiabilité d'un locataire (0-100)
CREATE OR REPLACE FUNCTION public.tenant_reliability_score(_tenant uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  total_count integer;
  on_time_count integer;
BEGIN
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
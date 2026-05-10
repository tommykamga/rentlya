
-- Table de plans de remboursement de dette locataire
CREATE TABLE public.repayment_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  lease_id uuid,
  total_debt numeric NOT NULL CHECK (total_debt > 0),
  monthly_amount numeric NOT NULL CHECK (monthly_amount > 0),
  start_date date NOT NULL,
  end_date date,
  include_in_rent boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled', 'paused')),
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_repayment_plans_tenant ON public.repayment_plans(tenant_id);
CREATE INDEX idx_repayment_plans_entity_status ON public.repayment_plans(entity_id, status);

ALTER TABLE public.repayment_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "repayment_plans member read"
  ON public.repayment_plans FOR SELECT
  TO authenticated
  USING (is_entity_member(entity_id, auth.uid()));

CREATE POLICY "repayment_plans manager write"
  ON public.repayment_plans FOR ALL
  TO authenticated
  USING (has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role]))
  WITH CHECK (has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role]));

CREATE TRIGGER touch_repayment_plans_updated
  BEFORE UPDATE ON public.repayment_plans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Allocations : trace chaque paiement appliqué à un plan
CREATE TABLE public.repayment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES public.repayment_plans(id) ON DELETE CASCADE,
  payment_id uuid,
  amount numeric NOT NULL CHECK (amount > 0),
  allocated_on date NOT NULL DEFAULT CURRENT_DATE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_repayment_alloc_plan ON public.repayment_allocations(plan_id);

ALTER TABLE public.repayment_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "repayment_allocations member read"
  ON public.repayment_allocations FOR SELECT
  TO authenticated
  USING (is_entity_member(entity_id, auth.uid()));

CREATE POLICY "repayment_allocations finance write"
  ON public.repayment_allocations FOR ALL
  TO authenticated
  USING (has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]))
  WITH CHECK (has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]));

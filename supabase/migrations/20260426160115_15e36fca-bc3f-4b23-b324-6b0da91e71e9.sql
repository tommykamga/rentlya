-- Add lease metadata columns
ALTER TABLE public.leases
  ADD COLUMN IF NOT EXISTS reference text,
  ADD COLUMN IF NOT EXISTS contract_url text;

-- ============================================================
-- Table: rent_revisions
-- Tracks rent changes applied at a specific date for a lease.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.rent_revisions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_id uuid NOT NULL,
  lease_id uuid NOT NULL REFERENCES public.leases(id) ON DELETE CASCADE,
  effective_date date NOT NULL,
  previous_rent numeric NOT NULL DEFAULT 0,
  new_rent numeric NOT NULL,
  previous_charges numeric NOT NULL DEFAULT 0,
  new_charges numeric NOT NULL DEFAULT 0,
  reason text,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rent_revisions_lease ON public.rent_revisions(lease_id, effective_date);
CREATE INDEX IF NOT EXISTS idx_rent_revisions_entity ON public.rent_revisions(entity_id);

ALTER TABLE public.rent_revisions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "rent_revisions member read"
  ON public.rent_revisions FOR SELECT
  TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));

CREATE POLICY "rent_revisions manager write"
  ON public.rent_revisions FOR ALL
  TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role]));

-- ============================================================
-- Table: lease_audit_log
-- Tracks all field-level changes to leases.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.lease_audit_log (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_id uuid NOT NULL,
  lease_id uuid NOT NULL REFERENCES public.leases(id) ON DELETE CASCADE,
  changed_by uuid,
  field_name text NOT NULL,
  old_value text,
  new_value text,
  note text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lease_audit_lease ON public.lease_audit_log(lease_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lease_audit_entity ON public.lease_audit_log(entity_id);

ALTER TABLE public.lease_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "lease_audit member read"
  ON public.lease_audit_log FOR SELECT
  TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));

CREATE POLICY "lease_audit manager write"
  ON public.lease_audit_log FOR INSERT
  TO authenticated
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role]));
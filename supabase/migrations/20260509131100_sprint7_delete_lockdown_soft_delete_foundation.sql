-- =====================================================================
-- SPRINT 7.1 — DELETE Lockdown & Soft Delete Foundation
-- Goal:
--  - Remove client-side DELETE capability on critical business tables
--  - Keep existing SELECT/INSERT/UPDATE behavior (roles preserved)
--  - Add nullable soft-delete columns only (no backfill)
-- =====================================================================

-- -------------------------
-- 1) Soft delete columns
-- -------------------------

-- payments: void
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid;

-- receipts: cancel
ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid;

-- leases: archive
ALTER TABLE public.leases
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid;

-- tenants: archive
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid;

-- documents: delete
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid;

-- formal_notices: cancel
ALTER TABLE public.formal_notices
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid;

-- repayment_plans: archive
ALTER TABLE public.repayment_plans
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid;

-- repayment_allocations: void
ALTER TABLE public.repayment_allocations
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid;

-- entities: archive
ALTER TABLE public.entities
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid;


-- -------------------------
-- 2) RLS DELETE lockdown
-- -------------------------

-- NOTE:
-- - We DO NOT touch SELECT policies.
-- - We replace broad FOR ALL write policies by INSERT + UPDATE only.
-- - We drop explicit DELETE on entities (hard delete) to block destructive deletion.

-- ========== payments ==========
DROP POLICY IF EXISTS "payments finance write" ON public.payments;

CREATE POLICY "payments finance insert"
ON public.payments
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

CREATE POLICY "payments finance update"
ON public.payments
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

-- ========== receipts ==========
DROP POLICY IF EXISTS "receipts finance write" ON public.receipts;

CREATE POLICY "receipts finance insert"
ON public.receipts
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

CREATE POLICY "receipts finance update"
ON public.receipts
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

-- ========== repayment_allocations ==========
DROP POLICY IF EXISTS "repayment_allocations finance write" ON public.repayment_allocations;

CREATE POLICY "repayment_allocations finance insert"
ON public.repayment_allocations
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

CREATE POLICY "repayment_allocations finance update"
ON public.repayment_allocations
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

-- ========== repayment_plans ==========
DROP POLICY IF EXISTS "repayment_plans manager write" ON public.repayment_plans;

CREATE POLICY "repayment_plans manager insert"
ON public.repayment_plans
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
);

CREATE POLICY "repayment_plans manager update"
ON public.repayment_plans
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
);

-- ========== leases ==========
DROP POLICY IF EXISTS "leases manager write" ON public.leases;

CREATE POLICY "leases manager insert"
ON public.leases
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
);

CREATE POLICY "leases manager update"
ON public.leases
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
);

-- ========== tenants ==========
DROP POLICY IF EXISTS "tenants manager write" ON public.tenants;

CREATE POLICY "tenants manager insert"
ON public.tenants
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
);

CREATE POLICY "tenants manager update"
ON public.tenants
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role])
);

-- ========== documents ==========
DROP POLICY IF EXISTS "documents manager write" ON public.documents;

CREATE POLICY "documents manager insert"
ON public.documents
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

CREATE POLICY "documents manager update"
ON public.documents
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

-- ========== formal_notices ==========
DROP POLICY IF EXISTS "formal_notices finance write" ON public.formal_notices;

CREATE POLICY "formal_notices finance insert"
ON public.formal_notices
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

CREATE POLICY "formal_notices finance update"
ON public.formal_notices
FOR UPDATE
TO authenticated
USING (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
)
WITH CHECK (
  public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
);

-- ========== entities ==========
-- Remove hard delete capability.
DROP POLICY IF EXISTS "Owners can delete their entities" ON public.entities;


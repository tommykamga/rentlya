-- =====================================================================
-- SPRINT 7.2.3 — Logs RLS Hardening (Masked Read Path compatible)
-- Restrict SELECT on sensitive logs to owner/manager/accountant.
-- Keep legacy PII columns for compatibility (no drops).
-- =====================================================================

-- -------------------------
-- notice_send_logs: restrict read
-- -------------------------
DROP POLICY IF EXISTS "notice_send_logs member read" ON public.notice_send_logs;

CREATE POLICY "notice_send_logs finance read"
  ON public.notice_send_logs
  FOR SELECT
  TO authenticated
  USING (
    public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
  );

-- -------------------------
-- reminder_logs: restrict read
-- -------------------------
DROP POLICY IF EXISTS "reminder_logs member read" ON public.reminder_logs;

CREATE POLICY "reminder_logs finance read"
  ON public.reminder_logs
  FOR SELECT
  TO authenticated
  USING (
    public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
  );

-- -------------------------
-- bulk_send_logs: restrict read (contains recipient/error)
-- -------------------------
DROP POLICY IF EXISTS "bulk_send_logs member read" ON public.bulk_send_logs;

CREATE POLICY "bulk_send_logs finance read"
  ON public.bulk_send_logs
  FOR SELECT
  TO authenticated
  USING (
    public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role])
  );


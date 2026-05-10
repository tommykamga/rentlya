-- =====================================================================
-- SPRINT 7.2.2 — PII Minimization (Write Path)
-- Add minimized columns to logs while keeping legacy PII columns.
-- =====================================================================

-- -------------------------
-- notice_send_logs additions
-- -------------------------
ALTER TABLE public.notice_send_logs
  ADD COLUMN IF NOT EXISTS recipient_masked text,
  ADD COLUMN IF NOT EXISTS recipient_hash text,
  ADD COLUMN IF NOT EXISTS error_code text;

-- -------------------------
-- reminder_logs additions
-- -------------------------
ALTER TABLE public.reminder_logs
  ADD COLUMN IF NOT EXISTS recipient_masked text,
  ADD COLUMN IF NOT EXISTS recipient_hash text,
  ADD COLUMN IF NOT EXISTS subject_hash text,
  ADD COLUMN IF NOT EXISTS message_hash text,
  ADD COLUMN IF NOT EXISTS template_key text,
  ADD COLUMN IF NOT EXISTS error_code text;


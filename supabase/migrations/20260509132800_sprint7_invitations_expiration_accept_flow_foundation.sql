-- =====================================================================
-- SPRINT 7.3.1 — Invitations Expiration + Accept Flow Foundation
-- - Add expires_at with default now()+14 days
-- - Backfill pending invitations missing expires_at
-- =====================================================================

ALTER TABLE public.invitations
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- Default for future rows
ALTER TABLE public.invitations
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '14 days');

-- Backfill existing pending invitations
UPDATE public.invitations
SET expires_at = created_at + interval '14 days'
WHERE status = 'pending'
  AND expires_at IS NULL;


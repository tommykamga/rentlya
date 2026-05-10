-- Add columns to receipts for enhanced payment notices (avis d'échéance)
ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS arrears_breakdown jsonb,
  ADD COLUMN IF NOT EXISTS arrears_total numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS upcoming_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS custom_message text,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS last_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_sent_channel text,
  ADD COLUMN IF NOT EXISTS auto_generated boolean NOT NULL DEFAULT false;

-- Anti-duplicate index for notices (only one notice per lease/month)
CREATE UNIQUE INDEX IF NOT EXISTS receipts_notice_unique
  ON public.receipts (lease_id, period_start)
  WHERE type = 'notice';

-- Logs of notice sends (separate from bulk_send_logs to track auto and manual sends)
CREATE TABLE IF NOT EXISTS public.notice_send_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  lease_id uuid,
  period_start date NOT NULL,
  channel text NOT NULL,
  status text NOT NULL DEFAULT 'sent',
  recipient text,
  error text,
  triggered_by text NOT NULL DEFAULT 'auto',
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notice_send_logs_tenant_idx
  ON public.notice_send_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notice_send_logs_entity_idx
  ON public.notice_send_logs (entity_id, created_at DESC);

ALTER TABLE public.notice_send_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "notice_send_logs member read"
  ON public.notice_send_logs
  FOR SELECT
  TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));

CREATE POLICY "notice_send_logs finance write"
  ON public.notice_send_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]));
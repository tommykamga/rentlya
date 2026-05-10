
CREATE TABLE public.bulk_send_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  lease_id uuid,
  period_start date NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','whatsapp','download')),
  recipient text,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','error','skipped')),
  error text,
  triggered_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_bulk_send_logs_entity_period
  ON public.bulk_send_logs (entity_id, period_start);
CREATE INDEX idx_bulk_send_logs_receipt
  ON public.bulk_send_logs (receipt_id);

-- One successful send per receipt per channel
CREATE UNIQUE INDEX uniq_bulk_send_logs_sent
  ON public.bulk_send_logs (receipt_id, channel)
  WHERE status = 'sent';

ALTER TABLE public.bulk_send_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bulk_send_logs member read"
  ON public.bulk_send_logs FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));

CREATE POLICY "bulk_send_logs finance write"
  ON public.bulk_send_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(),
    ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role]));

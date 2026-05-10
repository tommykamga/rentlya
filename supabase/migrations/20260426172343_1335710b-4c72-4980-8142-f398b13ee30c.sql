-- Extensions for scheduled HTTP calls
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Per-entity reminder configuration
CREATE TABLE IF NOT EXISTS public.reminder_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT true,
  channel_email boolean NOT NULL DEFAULT true,
  channel_whatsapp boolean NOT NULL DEFAULT false,
  -- offsets in days relative to lease.due_day (negative = before due, positive = after)
  offset_pre integer NOT NULL DEFAULT -3,
  offset_late1 integer NOT NULL DEFAULT 1,
  offset_late2 integer NOT NULL DEFAULT 5,
  offset_late3 integer NOT NULL DEFAULT 10,
  offset_critical integer NOT NULL DEFAULT 15,
  enable_critical boolean NOT NULL DEFAULT true,
  custom_messages jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reminder_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reminder_settings member read"
  ON public.reminder_settings FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));

CREATE POLICY "reminder_settings manager write"
  ON public.reminder_settings FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role]));

CREATE TRIGGER reminder_settings_updated_at
  BEFORE UPDATE ON public.reminder_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Sent reminders log
CREATE TABLE IF NOT EXISTS public.reminder_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  lease_id uuid,
  receipt_id uuid,
  period_start date NOT NULL,
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  channel text NOT NULL CHECK (channel IN ('email','whatsapp','in_app')),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','failed','skipped')),
  recipient text,
  subject text,
  message text,
  error text,
  triggered_by text NOT NULL DEFAULT 'auto' CHECK (triggered_by IN ('auto','manual')),
  remaining_amount numeric,
  currency text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reminder_logs_entity_idx ON public.reminder_logs(entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reminder_logs_tenant_idx ON public.reminder_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reminder_logs_dedupe_idx
  ON public.reminder_logs(tenant_id, period_start, level, channel);

ALTER TABLE public.reminder_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reminder_logs member read"
  ON public.reminder_logs FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));

CREATE POLICY "reminder_logs finance write"
  ON public.reminder_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role,'manager'::app_role,'accountant'::app_role]));
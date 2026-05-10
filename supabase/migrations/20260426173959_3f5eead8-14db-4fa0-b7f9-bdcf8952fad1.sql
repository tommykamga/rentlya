-- Formal notices (mise en demeure) tracking
CREATE TABLE public.formal_notices (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  entity_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  lease_id uuid,
  reference text NOT NULL,
  amount_due numeric NOT NULL DEFAULT 0,
  currency text NOT NULL,
  deadline_date date NOT NULL,
  issued_on date NOT NULL DEFAULT CURRENT_DATE,
  pdf_url text,
  status text NOT NULL DEFAULT 'generated', -- generated | sent | acknowledged
  channel text, -- email | whatsapp | manual | null
  sent_at timestamp with time zone,
  internal_note text,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX idx_formal_notices_entity ON public.formal_notices(entity_id);
CREATE INDEX idx_formal_notices_tenant ON public.formal_notices(tenant_id);

ALTER TABLE public.formal_notices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "formal_notices member read"
ON public.formal_notices
FOR SELECT
TO authenticated
USING (is_entity_member(entity_id, auth.uid()));

CREATE POLICY "formal_notices finance write"
ON public.formal_notices
FOR ALL
TO authenticated
USING (has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]))
WITH CHECK (has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]));

CREATE TRIGGER formal_notices_touch_updated_at
BEFORE UPDATE ON public.formal_notices
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
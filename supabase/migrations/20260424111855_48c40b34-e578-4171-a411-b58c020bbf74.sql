
-- ============== ENUMS ==============
CREATE TYPE public.app_role AS ENUM ('owner','manager','accountant','viewer');
CREATE TYPE public.entity_type AS ENUM ('individual','company');
CREATE TYPE public.property_type AS ENUM ('apartment','house','room','commercial');
CREATE TYPE public.property_status AS ENUM ('occupied','vacant','seasonal','archived');
CREATE TYPE public.lease_status AS ENUM ('active','ended','archived');
CREATE TYPE public.lease_frequency AS ENUM ('monthly','weekly','nightly');
CREATE TYPE public.payment_category AS ENUM ('rent','deposit','fees','seasonal','other');
CREATE TYPE public.expense_category AS ENUM ('maintenance','taxes','insurance','utilities','cleaning','other');
CREATE TYPE public.receipt_type AS ENUM ('notice','receipt');
CREATE TYPE public.receipt_status AS ENUM ('draft','sent','paid');
CREATE TYPE public.invitation_status AS ENUM ('pending','accepted','revoked');
CREATE TYPE public.currency_code AS ENUM ('XAF','EUR','USD','CAD');
CREATE TYPE public.country_code AS ENUM ('CM','FR','US','CA');

-- ============== PROFILES ==============
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  email TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "profiles self read" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY "profiles self update" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid());
CREATE POLICY "profiles self insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

-- ============== ENTITIES ==============
CREATE TABLE public.entities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  country country_code NOT NULL,
  currency currency_code NOT NULL,
  type entity_type NOT NULL DEFAULT 'individual',
  contact_email TEXT,
  contact_phone TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.entities ENABLE ROW LEVEL SECURITY;

-- ============== ENTITY USERS (membership + roles) ==============
CREATE TABLE public.entity_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role app_role NOT NULL DEFAULT 'viewer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entity_id, user_id)
);
ALTER TABLE public.entity_users ENABLE ROW LEVEL SECURITY;

-- Security definer helpers (avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.is_entity_member(_entity UUID, _user UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.entity_users WHERE entity_id = _entity AND user_id = _user);
$$;

CREATE OR REPLACE FUNCTION public.entity_role(_entity UUID, _user UUID)
RETURNS app_role LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.entity_users WHERE entity_id = _entity AND user_id = _user LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_entity_role(_entity UUID, _user UUID, _roles app_role[])
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.entity_users WHERE entity_id = _entity AND user_id = _user AND role = ANY(_roles));
$$;

-- Entities policies
CREATE POLICY "entities member read" ON public.entities FOR SELECT TO authenticated
  USING (public.is_entity_member(id, auth.uid()));
CREATE POLICY "entities owner insert" ON public.entities FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());
CREATE POLICY "entities owner update" ON public.entities FOR UPDATE TO authenticated
  USING (public.has_entity_role(id, auth.uid(), ARRAY['owner','manager']::app_role[]));

-- Auto-add creator as owner
CREATE OR REPLACE FUNCTION public.add_entity_owner()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.entity_users(entity_id, user_id, role) VALUES (NEW.id, NEW.created_by, 'owner');
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_add_entity_owner AFTER INSERT ON public.entities
  FOR EACH ROW EXECUTE FUNCTION public.add_entity_owner();

-- entity_users policies
CREATE POLICY "entity_users member read" ON public.entity_users FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "entity_users owner manage" ON public.entity_users FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner']::app_role[]) OR user_id = auth.uid());

-- ============== PROPERTIES (LOTS) ==============
CREATE TABLE public.properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  country country_code NOT NULL,
  city TEXT,
  address TEXT,
  type property_type NOT NULL DEFAULT 'apartment',
  rent NUMERIC(12,2) NOT NULL DEFAULT 0,
  charges NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency currency_code NOT NULL,
  status property_status NOT NULL DEFAULT 'vacant',
  notes TEXT,
  cover_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
CREATE POLICY "properties member read" ON public.properties FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "properties manager write" ON public.properties FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]));

-- ============== TENANTS ==============
CREATE TABLE public.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  country country_code,
  id_document_url TEXT,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  entry_date DATE,
  deposit NUMERIC(12,2) DEFAULT 0,
  is_former BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenants member read" ON public.tenants FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "tenants manager write" ON public.tenants FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]));

-- ============== LEASES ==============
CREATE TABLE public.leases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE,
  rent NUMERIC(12,2) NOT NULL DEFAULT 0,
  charges NUMERIC(12,2) NOT NULL DEFAULT 0,
  deposit NUMERIC(12,2) NOT NULL DEFAULT 0,
  frequency lease_frequency NOT NULL DEFAULT 'monthly',
  status lease_status NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.leases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "leases member read" ON public.leases FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "leases manager write" ON public.leases FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]));

-- ============== PAYMENTS (income) ==============
CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  lease_id UUID REFERENCES public.leases(id) ON DELETE SET NULL,
  tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
  category payment_category NOT NULL DEFAULT 'rent',
  amount NUMERIC(12,2) NOT NULL,
  currency currency_code NOT NULL,
  paid_on DATE NOT NULL DEFAULT CURRENT_DATE,
  period_start DATE,
  period_end DATE,
  note TEXT,
  attachment_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payments member read" ON public.payments FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "payments finance write" ON public.payments FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]));

-- ============== EXPENSES ==============
CREATE TABLE public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  category expense_category NOT NULL DEFAULT 'maintenance',
  amount NUMERIC(12,2) NOT NULL,
  currency currency_code NOT NULL,
  spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT,
  attachment_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "expenses member read" ON public.expenses FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "expenses finance write" ON public.expenses FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]));

-- ============== DOCUMENTS ==============
CREATE TABLE public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
  lease_id UUID REFERENCES public.leases(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  file_url TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "documents member read" ON public.documents FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "documents manager write" ON public.documents FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]));

-- ============== RECEIPTS ==============
CREATE TABLE public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  lease_id UUID REFERENCES public.leases(id) ON DELETE SET NULL,
  tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  type receipt_type NOT NULL DEFAULT 'receipt',
  status receipt_status NOT NULL DEFAULT 'draft',
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  currency currency_code NOT NULL,
  pdf_url TEXT,
  number TEXT,
  issued_on DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "receipts member read" ON public.receipts FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "receipts finance write" ON public.receipts FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]));

-- ============== SEASONAL BOOKINGS ==============
CREATE TABLE public.seasonal_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  guest_name TEXT NOT NULL,
  guest_contact TEXT,
  check_in DATE NOT NULL,
  check_out DATE NOT NULL,
  nights INT GENERATED ALWAYS AS (GREATEST(check_out - check_in, 0)) STORED,
  price_per_night NUMERIC(12,2) NOT NULL,
  cleaning_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  platform TEXT,
  commission NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency currency_code NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.seasonal_bookings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "seasonal member read" ON public.seasonal_bookings FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "seasonal manager write" ON public.seasonal_bookings FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager','accountant']::app_role[]));

-- ============== INVITATIONS ==============
CREATE TABLE public.invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role app_role NOT NULL DEFAULT 'viewer',
  status invitation_status NOT NULL DEFAULT 'pending',
  invited_by UUID NOT NULL REFERENCES auth.users(id),
  token UUID NOT NULL DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(entity_id, email)
);
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invitations member read" ON public.invitations FOR SELECT TO authenticated
  USING (public.is_entity_member(entity_id, auth.uid()));
CREATE POLICY "invitations owner manage" ON public.invitations FOR ALL TO authenticated
  USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]))
  WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner','manager']::app_role[]));

-- ============== updated_at trigger ==============
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER trg_entities_touch BEFORE UPDATE ON public.entities FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_properties_touch BEFORE UPDATE ON public.properties FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_tenants_touch BEFORE UPDATE ON public.tenants FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_leases_touch BEFORE UPDATE ON public.leases FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============== auto-create profile on signup ==============
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email,'@',1)))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============== STORAGE BUCKETS ==============
INSERT INTO storage.buckets (id, name, public) VALUES
  ('documents','documents', false),
  ('receipts','receipts', false),
  ('id-documents','id-documents', false),
  ('property-images','property-images', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies: members of any entity can read/write their entity files; we scope by path prefix `entity_id/...`
CREATE POLICY "storage docs read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id IN ('documents','receipts','id-documents')
    AND public.is_entity_member((split_part(name,'/',1))::uuid, auth.uid()));
CREATE POLICY "storage docs write" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('documents','receipts','id-documents','property-images')
    AND public.is_entity_member((split_part(name,'/',1))::uuid, auth.uid()));
CREATE POLICY "storage docs update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id IN ('documents','receipts','id-documents','property-images')
    AND public.is_entity_member((split_part(name,'/',1))::uuid, auth.uid()));
CREATE POLICY "storage docs delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id IN ('documents','receipts','id-documents','property-images')
    AND public.is_entity_member((split_part(name,'/',1))::uuid, auth.uid()));
CREATE POLICY "storage property images public read" ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'property-images');

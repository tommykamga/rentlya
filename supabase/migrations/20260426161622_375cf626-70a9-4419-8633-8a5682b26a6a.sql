-- Add housing aid (APL/CAF) fields to leases
ALTER TABLE public.leases
  ADD COLUMN IF NOT EXISTS housing_aid_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS housing_aid_type text,
  ADD COLUMN IF NOT EXISTS housing_aid_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS housing_aid_payee text NOT NULL DEFAULT 'landlord',
  ADD COLUMN IF NOT EXISTS housing_aid_start_date date,
  ADD COLUMN IF NOT EXISTS housing_aid_end_date date,
  ADD COLUMN IF NOT EXISTS housing_aid_mode text NOT NULL DEFAULT 'monthly';

COMMENT ON COLUMN public.leases.housing_aid_payee IS 'landlord = versée au bailleur (compte comme paiement), tenant = versée au locataire (ne compte pas)';
COMMENT ON COLUMN public.leases.housing_aid_type IS 'apl | caf | employer | local | other';
COMMENT ON COLUMN public.leases.housing_aid_mode IS 'monthly | irregular';
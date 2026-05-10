-- Auto-reference for parent property (immeuble/résidence regroupant des lots)
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS parent_property_id uuid REFERENCES public.properties(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS subtype text,
  ADD COLUMN IF NOT EXISTS global_status text,
  ADD COLUMN IF NOT EXISTS neighborhood text,
  ADD COLUMN IF NOT EXISTS surface_sqm numeric,
  ADD COLUMN IF NOT EXISTS rooms integer,
  ADD COLUMN IF NOT EXISTS bedrooms integer,
  ADD COLUMN IF NOT EXISTS bathrooms integer,
  ADD COLUMN IF NOT EXISTS floor integer,
  ADD COLUMN IF NOT EXISTS furnished boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS parking boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS balcony boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS air_conditioning boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS equipped_kitchen boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_properties_parent ON public.properties(parent_property_id);

-- Validation : surface > 0 si renseignée
ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_surface_positive;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_surface_positive
  CHECK (surface_sqm IS NULL OR surface_sqm > 0);
-- Add new currencies and countries to existing enums.
-- Existing values are preserved; no data migration needed.
ALTER TYPE public.currency_code ADD VALUE IF NOT EXISTS 'XOF';
ALTER TYPE public.currency_code ADD VALUE IF NOT EXISTS 'GBP';
ALTER TYPE public.currency_code ADD VALUE IF NOT EXISTS 'CHF';

ALTER TYPE public.country_code ADD VALUE IF NOT EXISTS 'SN';
ALTER TYPE public.country_code ADD VALUE IF NOT EXISTS 'CI';
ALTER TYPE public.country_code ADD VALUE IF NOT EXISTS 'GB';
ALTER TYPE public.country_code ADD VALUE IF NOT EXISTS 'CH';
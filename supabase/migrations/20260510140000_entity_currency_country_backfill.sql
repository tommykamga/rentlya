-- Align entity + property currencies with country (safe backfill).
-- CM + EUR/null → XAF ; FR + null → XAF never forced here (only null → EUR).

UPDATE public.entities
SET currency = 'XAF'::public.currency_code
WHERE country = 'CM'::public.country_code
  AND (currency IS NULL OR currency = 'EUR'::public.currency_code);

UPDATE public.entities
SET currency = 'EUR'::public.currency_code
WHERE country = 'FR'::public.country_code
  AND currency IS NULL;

-- Lots created with wrong default while entity was already CM/XAF
UPDATE public.properties p
SET currency = 'XAF'::public.currency_code
FROM public.entities e
WHERE p.entity_id = e.id
  AND e.country = 'CM'::public.country_code
  AND (p.currency IS NULL OR p.currency = 'EUR'::public.currency_code);

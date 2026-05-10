-- =====================================================================
-- SPRINT 7.2.1 — Edge Functions P0 Anti-Abuse
-- - Advisory locks to prevent concurrent cron runs
-- - Per-entity daily usage quotas (service_role only)
-- =====================================================================

-- -------------------------
-- 1) Advisory lock RPCs
-- -------------------------

CREATE OR REPLACE FUNCTION public.try_edge_function_lock(_lock_key text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pg_try_advisory_lock(hashtext(_lock_key));
$$;

CREATE OR REPLACE FUNCTION public.release_edge_function_lock(_lock_key text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pg_advisory_unlock(hashtext(_lock_key));
$$;

REVOKE ALL ON FUNCTION public.try_edge_function_lock(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_edge_function_lock(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.try_edge_function_lock(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_edge_function_lock(text) TO service_role;


-- -------------------------
-- 2) Daily usage table
-- -------------------------

CREATE TABLE IF NOT EXISTS public.edge_function_daily_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  function_name text NOT NULL,
  usage_date date NOT NULL DEFAULT current_date,
  count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(entity_id, function_name, usage_date)
);

ALTER TABLE public.edge_function_daily_usage ENABLE ROW LEVEL SECURITY;
-- No policies: service_role only via RPC.

DROP TRIGGER IF EXISTS trg_edge_function_daily_usage_updated_at ON public.edge_function_daily_usage;
CREATE TRIGGER trg_edge_function_daily_usage_updated_at
  BEFORE UPDATE ON public.edge_function_daily_usage
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


-- -------------------------
-- 3) Atomic increment + limit RPC
-- -------------------------

CREATE OR REPLACE FUNCTION public.increment_edge_function_usage(
  _entity_id uuid,
  _function_name text,
  _increment integer,
  _daily_limit integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _ok boolean := false;
  _tmp integer;
BEGIN
  IF _entity_id IS NULL OR _function_name IS NULL OR length(_function_name) = 0 THEN
    RETURN false;
  END IF;
  IF _increment IS NULL OR _increment <= 0 THEN
    RETURN false;
  END IF;
  IF _daily_limit IS NULL OR _daily_limit <= 0 THEN
    RETURN false;
  END IF;
  IF _increment > _daily_limit THEN
    RETURN false;
  END IF;

  -- Ensure the entity exists (avoid silent usage table pollution)
  IF NOT EXISTS (SELECT 1 FROM public.entities e WHERE e.id = _entity_id) THEN
    RETURN false;
  END IF;

  -- Atomic upsert within limit.
  INSERT INTO public.edge_function_daily_usage(entity_id, function_name, usage_date, count)
  VALUES (_entity_id, _function_name, current_date, _increment)
  ON CONFLICT (entity_id, function_name, usage_date) DO UPDATE
    SET count = public.edge_function_daily_usage.count + _increment
    WHERE (public.edge_function_daily_usage.count + _increment) <= _daily_limit
  RETURNING count INTO _tmp;

  IF FOUND THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_edge_function_usage(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_edge_function_usage(uuid, text, integer, integer) TO service_role;


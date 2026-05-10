CREATE OR REPLACE FUNCTION public.shares_entity_with(_a uuid, _b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.entity_users eu1
    JOIN public.entity_users eu2 ON eu1.entity_id = eu2.entity_id
    WHERE eu1.user_id = _a AND eu2.user_id = _b
  );
$$;

REVOKE ALL ON FUNCTION public.shares_entity_with(uuid, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.shares_entity_with(uuid, uuid) TO authenticated;

CREATE POLICY "profiles co-member read"
ON public.profiles
FOR SELECT
TO authenticated
USING (public.shares_entity_with(auth.uid(), id));
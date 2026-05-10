DROP POLICY IF EXISTS "entity_users owner manage" ON public.entity_users;

CREATE POLICY "entity_users owner manage"
ON public.entity_users
AS PERMISSIVE
FOR ALL
TO authenticated
USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role]))
WITH CHECK (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role]));
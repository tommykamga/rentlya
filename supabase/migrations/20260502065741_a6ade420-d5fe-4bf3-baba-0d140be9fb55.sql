-- Restrict SELECT on invitations to owners/managers only
DROP POLICY IF EXISTS "invitations member read" ON public.invitations;

CREATE POLICY "invitations owner read"
ON public.invitations
FOR SELECT
TO authenticated
USING (public.has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role]));
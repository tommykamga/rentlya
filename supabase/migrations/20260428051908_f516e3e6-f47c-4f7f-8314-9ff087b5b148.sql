-- Allow owners to delete their own entities.
CREATE POLICY "Owners can delete their entities"
ON public.entities
FOR DELETE
TO authenticated
USING (
  owner_user_id = auth.uid()
  OR has_entity_role(id, auth.uid(), ARRAY['owner'::app_role])
);

-- Allow owners to delete entity_users rows (membership cleanup before entity deletion).
CREATE POLICY "Owners can delete entity memberships"
ON public.entity_users
FOR DELETE
TO authenticated
USING (
  has_entity_role(entity_id, auth.uid(), ARRAY['owner'::app_role])
);
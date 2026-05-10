
UPDATE storage.buckets SET public = false WHERE id = 'property-images';
DROP POLICY IF EXISTS "storage property images public read" ON storage.objects;
-- Members can read property images of their entity (path-prefix entity_id/...)
CREATE POLICY "storage property images member read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'property-images' AND public.is_entity_member((split_part(name,'/',1))::uuid, auth.uid()));

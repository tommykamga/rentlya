-- Tighten storage UPDATE/DELETE/INSERT policies: require owner/manager/accountant role
DROP POLICY IF EXISTS "storage docs update" ON storage.objects;
DROP POLICY IF EXISTS "storage docs delete" ON storage.objects;
DROP POLICY IF EXISTS "storage docs write" ON storage.objects;

CREATE POLICY "storage docs write"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = ANY (ARRAY['documents','receipts','id-documents','property-images'])
  AND public.has_entity_role(
    (split_part(name, '/', 1))::uuid,
    auth.uid(),
    ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]
  )
);

CREATE POLICY "storage docs update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = ANY (ARRAY['documents','receipts','id-documents','property-images'])
  AND public.has_entity_role(
    (split_part(name, '/', 1))::uuid,
    auth.uid(),
    ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]
  )
)
WITH CHECK (
  bucket_id = ANY (ARRAY['documents','receipts','id-documents','property-images'])
  AND public.has_entity_role(
    (split_part(name, '/', 1))::uuid,
    auth.uid(),
    ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]
  )
);

CREATE POLICY "storage docs delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = ANY (ARRAY['documents','receipts','id-documents','property-images'])
  AND public.has_entity_role(
    (split_part(name, '/', 1))::uuid,
    auth.uid(),
    ARRAY['owner'::app_role, 'manager'::app_role, 'accountant'::app_role]
  )
);
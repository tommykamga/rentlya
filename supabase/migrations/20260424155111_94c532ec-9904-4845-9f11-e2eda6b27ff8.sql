-- 1. Rename created_by to owner_user_id and add FK to auth.users
ALTER TABLE public.entities RENAME COLUMN created_by TO owner_user_id;

ALTER TABLE public.entities
  ALTER COLUMN owner_user_id SET NOT NULL;

-- Add FK to auth.users (drop if exists first to be idempotent)
ALTER TABLE public.entities
  DROP CONSTRAINT IF EXISTS entities_owner_user_id_fkey;

ALTER TABLE public.entities
  ADD CONSTRAINT entities_owner_user_id_fkey
  FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- 2. Update the add_entity_owner trigger function to use the new column name
CREATE OR REPLACE FUNCTION public.add_entity_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.entity_users(entity_id, user_id, role)
  VALUES (NEW.id, NEW.owner_user_id, 'owner')
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$function$;

-- 3. Ensure RLS is enabled
ALTER TABLE public.entities ENABLE ROW LEVEL SECURITY;

-- 4. Drop existing entity policies and recreate per spec
DROP POLICY IF EXISTS "entities member read" ON public.entities;
DROP POLICY IF EXISTS "entities owner insert" ON public.entities;
DROP POLICY IF EXISTS "entities owner update" ON public.entities;
DROP POLICY IF EXISTS "Users can create own entities" ON public.entities;
DROP POLICY IF EXISTS "Users can view own or shared entities" ON public.entities;
DROP POLICY IF EXISTS "Users can update own or managed entities" ON public.entities;
DROP POLICY IF EXISTS "Users can delete own entities" ON public.entities;

-- INSERT: only as self
CREATE POLICY "Users can create own entities"
ON public.entities
FOR INSERT
TO authenticated
WITH CHECK (owner_user_id = auth.uid());

-- SELECT: owner OR member via entity_users
CREATE POLICY "Users can view own or shared entities"
ON public.entities
FOR SELECT
TO authenticated
USING (
  owner_user_id = auth.uid()
  OR public.is_entity_member(id, auth.uid())
);

-- UPDATE: owner OR owner/manager role
CREATE POLICY "Users can update own or managed entities"
ON public.entities
FOR UPDATE
TO authenticated
USING (
  owner_user_id = auth.uid()
  OR public.has_entity_role(id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role])
)
WITH CHECK (
  owner_user_id = auth.uid()
  OR public.has_entity_role(id, auth.uid(), ARRAY['owner'::app_role, 'manager'::app_role])
);

-- No DELETE policy → hard delete blocked. Use status/archive instead.

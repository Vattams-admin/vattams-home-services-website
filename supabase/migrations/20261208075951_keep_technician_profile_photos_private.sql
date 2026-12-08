-- Match the production bucket's private setting in fresh environments.
-- Deploy the signed-photo consumers before applying this to any environment
-- that still serves these photos through public URLs.
BEGIN;

UPDATE storage.buckets SET public = false WHERE id = 'technician-photos';
DROP POLICY IF EXISTS "anon_select_technician_photos" ON storage.objects;
DROP POLICY IF EXISTS "anon_insert_technician_photos" ON storage.objects;
DROP POLICY IF EXISTS "anon_update_technician_photos" ON storage.objects;

COMMIT;

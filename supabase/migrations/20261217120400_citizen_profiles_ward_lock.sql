BEGIN;

-- 1. Extend public.profiles for citizen profile photo, home GPS coordinates, and ward verification lock.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_path text,
  ADD COLUMN IF NOT EXISTS home_latitude double precision,
  ADD COLUMN IF NOT EXISTS home_longitude double precision,
  ADD COLUMN IF NOT EXISTS home_accuracy_m double precision,
  ADD COLUMN IF NOT EXISTS ward_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ward_verified_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ward_verified_at timestamptz;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_avatar_path_len_check,
  ADD CONSTRAINT profiles_avatar_path_len_check
    CHECK (avatar_path IS NULL OR char_length(btrim(avatar_path)) <= 512),
  DROP CONSTRAINT IF EXISTS profiles_home_coords_pair_check,
  ADD CONSTRAINT profiles_home_coords_pair_check
    CHECK ((home_latitude IS NULL) = (home_longitude IS NULL)),
  DROP CONSTRAINT IF EXISTS profiles_home_lat_check,
  ADD CONSTRAINT profiles_home_lat_check
    CHECK (home_latitude IS NULL OR home_latitude BETWEEN -90 AND 90),
  DROP CONSTRAINT IF EXISTS profiles_home_lng_check,
  ADD CONSTRAINT profiles_home_lng_check
    CHECK (home_longitude IS NULL OR home_longitude BETWEEN -180 AND 180),
  DROP CONSTRAINT IF EXISTS profiles_home_accuracy_check,
  ADD CONSTRAINT profiles_home_accuracy_check
    CHECK (home_accuracy_m IS NULL OR (home_accuracy_m >= 0 AND home_accuracy_m <= 100000));

-- Allow authenticated owners to update permitted profile columns including avatar_path.
GRANT UPDATE (full_name, phone, address, avatar_path) ON public.profiles TO authenticated;

-- Extend privileged column update trigger to also prevent direct client mutation of ward verification/assignment columns.
CREATE OR REPLACE FUNCTION public.pwm_guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF current_user = 'authenticated' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
      OR NEW.account_status IS DISTINCT FROM OLD.account_status
      OR NEW.ward_id IS DISTINCT FROM OLD.ward_id
      OR NEW.ward_verified IS DISTINCT FROM OLD.ward_verified
      OR NEW.ward_verified_by IS DISTINCT FROM OLD.ward_verified_by
      OR NEW.ward_verified_at IS DISTINCT FROM OLD.ward_verified_at THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Direct updates to privileged role, status, or verified ward columns are prohibited';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Private storage bucket & RLS for optional citizen/staff profile photographs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-avatars',
  'profile-avatars',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS pwm_avatars_owner_select ON storage.objects;
DROP POLICY IF EXISTS pwm_avatars_owner_insert ON storage.objects;
DROP POLICY IF EXISTS pwm_avatars_owner_update ON storage.objects;
DROP POLICY IF EXISTS pwm_avatars_owner_delete ON storage.objects;

CREATE POLICY pwm_avatars_owner_select
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'profile-avatars'
  AND (
    (storage.foldername(name))[1] = 'users'
    AND (
      (storage.foldername(name))[2] = auth.uid()::text
      OR public.pwm_is_super_admin()
      OR (
        (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND EXISTS (
          SELECT 1
          FROM public.profiles AS p
          WHERE p.id = ((storage.foldername(name))[2])::uuid
            AND public.pwm_ward_admin_can_view_profile(p.id, p.role, p.ward_id)
        )
      )
    )
  )
);

CREATE POLICY pwm_avatars_owner_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'profile-avatars'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

CREATE POLICY pwm_avatars_owner_update
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'profile-avatars'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'profile-avatars'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

CREATE POLICY pwm_avatars_owner_delete
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'profile-avatars'
  AND (storage.foldername(name))[1] = 'users'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

-- 3. Update auth signup trigger to persist optional home GPS & auto-verify ward when GPS matches active GIS boundary.
CREATE OR REPLACE FUNCTION public.pwm_handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  raw_full_name text;
  raw_phone text;
  raw_address text;
  raw_ward_id text;
  raw_lat text;
  raw_lng text;
  raw_acc text;
  parsed_lat double precision;
  parsed_lng double precision;
  parsed_acc double precision;
  selected_ward_id uuid;
  gps_matched_ward_id uuid;
  final_verified boolean := false;
BEGIN
  raw_full_name := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), '');
  raw_phone := COALESCE(
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), ''),
    NULLIF(pg_catalog.btrim(NEW.phone), '')
  );
  raw_address := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'address'), '');
  raw_ward_id := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'ward_id'), '');
  raw_lat := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'home_latitude'), '');
  raw_lng := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'home_longitude'), '');
  raw_acc := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'home_accuracy_m'), '');

  IF raw_lat ~ '^-?[0-9]+(\.[0-9]+)?$' AND raw_lng ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
    parsed_lat := raw_lat::double precision;
    parsed_lng := raw_lng::double precision;
    IF parsed_lat NOT BETWEEN -90 AND 90 OR parsed_lng NOT BETWEEN -180 AND 180 THEN
      parsed_lat := NULL;
      parsed_lng := NULL;
    END IF;
  END IF;

  IF parsed_lat IS NOT NULL AND raw_acc ~ '^[0-9]+(\.[0-9]+)?$' THEN
    parsed_acc := raw_acc::double precision;
    IF parsed_acc < 0 OR parsed_acc > 100000 THEN
      parsed_acc := NULL;
    END IF;
  END IF;

  IF parsed_lat IS NOT NULL AND parsed_lng IS NOT NULL THEN
    SELECT d.ward_id
    INTO gps_matched_ward_id
    FROM public.pwm_detect_ward_from_coordinates(parsed_lat, parsed_lng) AS d
    LIMIT 1;
  END IF;

  IF gps_matched_ward_id IS NOT NULL THEN
    selected_ward_id := gps_matched_ward_id;
    final_verified := true;
  ELSIF raw_ward_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT w.id
    INTO selected_ward_id
    FROM public.wards AS w
    WHERE w.id = raw_ward_id::uuid
      AND w.is_active = true;
  END IF;

  INSERT INTO public.profiles (
    id, email, full_name, phone, address, ward_id,
    home_latitude, home_longitude, home_accuracy_m, ward_verified, ward_verified_at
  )
  VALUES (
    NEW.id,
    pg_catalog.lower(pg_catalog.btrim(NEW.email)),
    CASE
      WHEN pg_catalog.char_length(raw_full_name) BETWEEN 1 AND 160 THEN raw_full_name
      ELSE NULL
    END,
    CASE
      WHEN pg_catalog.char_length(raw_phone) BETWEEN 7 AND 32 THEN raw_phone
      ELSE NULL
    END,
    CASE
      WHEN pg_catalog.char_length(raw_address) BETWEEN 1 AND 500 THEN raw_address
      ELSE NULL
    END,
    selected_ward_id,
    parsed_lat,
    parsed_lng,
    parsed_acc,
    final_verified,
    CASE WHEN final_verified THEN pg_catalog.now() ELSE NULL END
  );

  RETURN NEW;
END;
$function$;

-- 4. Update pwm_citizen_set_ward with GPS support and verification lock against arbitrary ward switching.
DROP FUNCTION IF EXISTS public.pwm_citizen_set_ward(uuid);

CREATE OR REPLACE FUNCTION public.pwm_citizen_set_ward(
  target_ward_id uuid,
  gps_lat double precision DEFAULT NULL,
  gps_lng double precision DEFAULT NULL,
  gps_accuracy_m double precision DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_ward_id uuid;
  currently_verified boolean;
  gps_matched_ward_id uuid;
  next_verified boolean := false;
BEGIN
  IF NOT public.pwm_is_active_citizen() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active citizen session is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.wards AS w
    WHERE w.id = target_ward_id
      AND w.is_active = true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Selected ward not found or inactive';
  END IF;

  SELECT p.ward_id, p.ward_verified
  INTO current_ward_id, currently_verified
  FROM public.profiles AS p
  WHERE p.id = auth.uid()
  FOR UPDATE;

  IF (gps_lat IS NULL) <> (gps_lng IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Supply both latitude and longitude together';
  END IF;

  IF gps_lat IS NOT NULL AND gps_lng IS NOT NULL THEN
    IF gps_lat NOT BETWEEN -90 AND 90 OR gps_lng NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid GPS coordinates';
    END IF;
    SELECT d.ward_id
    INTO gps_matched_ward_id
    FROM public.pwm_detect_ward_from_coordinates(gps_lat, gps_lng) AS d
    LIMIT 1;
  END IF;

  -- Prevent citizens from switching away from an already-verified ward unless GPS matches the target ward boundary.
  IF currently_verified AND current_ward_id IS DISTINCT FROM target_ward_id THEN
    IF gps_matched_ward_id IS DISTINCT FROM target_ward_id THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Your residential ward is already verified. Contact a municipal administrator for a ward correction.';
    END IF;
  END IF;

  next_verified := currently_verified OR (gps_matched_ward_id = target_ward_id);

  UPDATE public.profiles
  SET ward_id = target_ward_id,
      home_latitude = COALESCE(gps_lat, home_latitude),
      home_longitude = COALESCE(gps_lng, home_longitude),
      home_accuracy_m = COALESCE(gps_accuracy_m, home_accuracy_m),
      ward_verified = next_verified,
      ward_verified_at = CASE
        WHEN gps_matched_ward_id = target_ward_id THEN pg_catalog.now()
        ELSE ward_verified_at
      END
  WHERE id = auth.uid();
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_citizen_set_ward(uuid, double precision, double precision, double precision)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_citizen_set_ward(uuid, double precision, double precision, double precision)
  TO authenticated;

-- 5. Administrative ward correction & verification RPC for citizens.
CREATE OR REPLACE FUNCTION public.pwm_admin_verify_citizen_ward(
  target_profile_id uuid,
  target_ward_id uuid,
  correction_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  target_role text;
  old_ward_id uuid;
  ward_label text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required';
  END IF;

  SELECT 'Ward ' || w.ward_number || ' · ' || w.ward_name
  INTO ward_label
  FROM public.wards AS w
  WHERE w.id = target_ward_id
    AND w.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Target active ward not found';
  END IF;

  SELECT p.role, p.ward_id
  INTO target_role, old_ward_id
  FROM public.profiles AS p
  WHERE p.id = target_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Citizen profile not found';
  END IF;

  IF target_role <> 'citizen' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only citizen residential wards can be verified through this action';
  END IF;

  IF NOT public.pwm_is_super_admin() THEN
    IF NOT public.pwm_can_manage_ward(target_ward_id)
      OR (old_ward_id IS NOT NULL AND NOT public.pwm_can_manage_ward(old_ward_id)) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Ward administrators can only verify citizens within their assigned wards';
    END IF;
  END IF;

  UPDATE public.profiles
  SET ward_id = target_ward_id,
      ward_verified = true,
      ward_verified_by = auth.uid(),
      ward_verified_at = pg_catalog.now()
  WHERE id = target_profile_id;

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(),
    'citizen_ward_corrected',
    'profile',
    target_profile_id,
    pg_catalog.jsonb_build_object(
      'ward_id', target_ward_id,
      'previous_ward_id', old_ward_id,
      'note', NULLIF(pg_catalog.btrim(correction_note), '')
    )
  );

  INSERT INTO public.notifications (
    user_id, title, message, notification_type
  )
  VALUES (
    target_profile_id,
    'Residential ward verified',
    'Your residential ward assignment has been verified as ' || ward_label || '.',
    'system'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_admin_verify_citizen_ward(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_verify_citizen_ward(uuid, uuid, text)
  TO authenticated;

COMMIT;

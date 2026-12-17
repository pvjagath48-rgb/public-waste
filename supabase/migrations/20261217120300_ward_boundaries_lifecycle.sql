BEGIN;

-- 1. Add non-destructive lifecycle status to public.wards (deactivation preserves all historical records).
ALTER TABLE public.wards
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;

CREATE INDEX IF NOT EXISTS wards_active_number_idx
  ON public.wards (is_active, ward_number);

-- Additional foreign-key / composite indexes for ward-wise queries across profiles & schedules.
CREATE INDEX IF NOT EXISTS profiles_ward_role_idx
  ON public.profiles (ward_id, role);

CREATE INDEX IF NOT EXISTS collection_schedules_ward_date_idx
  ON public.collection_schedules (ward_id, scheduled_date);

-- Extend activity_logs entity_type to permit ward_boundary audit entries if needed.
ALTER TABLE public.activity_logs
  DROP CONSTRAINT IF EXISTS activity_logs_entity_type_check,
  ADD CONSTRAINT activity_logs_entity_type_check
    CHECK (entity_type IN (
      'profile', 'ward', 'ward_admin', 'ward_boundary', 'waste_category', 'complaint', 'complaint_image',
      'worker', 'worker_location', 'collection_task', 'collection_record',
      'collection_schedule', 'notification', 'feedback', 'smart_bin'
    ));

-- 2. Dedicated ward_boundaries entity synced safely with public.wards.
CREATE TABLE IF NOT EXISTS public.ward_boundaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ward_id uuid NOT NULL UNIQUE REFERENCES public.wards (id) ON DELETE CASCADE,
  boundary_geojson jsonb,
  center_lat double precision,
  center_lng double precision,
  radius_meters integer,
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ward_boundaries_center_pair_check
    CHECK ((center_lat IS NULL) = (center_lng IS NULL)),
  CONSTRAINT ward_boundaries_center_lat_check
    CHECK (center_lat IS NULL OR center_lat BETWEEN -90 AND 90),
  CONSTRAINT ward_boundaries_center_lng_check
    CHECK (center_lng IS NULL OR center_lng BETWEEN -180 AND 180),
  CONSTRAINT ward_boundaries_radius_check
    CHECK (radius_meters IS NULL OR radius_meters BETWEEN 50 AND 100000),
  CONSTRAINT ward_boundaries_geojson_check
    CHECK (
      boundary_geojson IS NULL
      OR (
        jsonb_typeof(boundary_geojson) = 'object'
        AND (boundary_geojson ->> 'type') IN ('Polygon', 'MultiPolygon', 'Feature')
      )
    )
);

CREATE INDEX IF NOT EXISTS ward_boundaries_active_idx
  ON public.ward_boundaries (is_active, ward_id);

DROP TRIGGER IF EXISTS pwm_ward_boundaries_set_updated_at ON public.ward_boundaries;
CREATE TRIGGER pwm_ward_boundaries_set_updated_at
BEFORE UPDATE ON public.ward_boundaries
FOR EACH ROW EXECUTE FUNCTION public.pwm_set_updated_at();

-- Backfill existing ward boundary definitions cleanly.
INSERT INTO public.ward_boundaries (
  ward_id, boundary_geojson, center_lat, center_lng, radius_meters, is_active
)
SELECT
  w.id,
  w.boundary_geojson,
  w.center_lat,
  w.center_lng,
  w.radius_meters,
  w.is_active
FROM public.wards AS w
ON CONFLICT (ward_id) DO UPDATE
SET boundary_geojson = EXCLUDED.boundary_geojson,
    center_lat = EXCLUDED.center_lat,
    center_lng = EXCLUDED.center_lng,
    radius_meters = EXCLUDED.radius_meters,
    is_active = EXCLUDED.is_active;

-- Two-way synchronization triggers (recursion guarded via pg_trigger_depth()).
CREATE OR REPLACE FUNCTION public.pwm_sync_ward_to_boundary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.ward_boundaries (
    ward_id, boundary_geojson, center_lat, center_lng, radius_meters, is_active, updated_by
  )
  VALUES (
    NEW.id,
    NEW.boundary_geojson,
    NEW.center_lat,
    NEW.center_lng,
    NEW.radius_meters,
    NEW.is_active,
    auth.uid()
  )
  ON CONFLICT (ward_id) DO UPDATE
  SET boundary_geojson = EXCLUDED.boundary_geojson,
      center_lat = EXCLUDED.center_lat,
      center_lng = EXCLUDED.center_lng,
      radius_meters = EXCLUDED.radius_meters,
      is_active = EXCLUDED.is_active,
      updated_by = auth.uid();

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_wards_sync_boundary_trigger ON public.wards;
CREATE TRIGGER pwm_wards_sync_boundary_trigger
AFTER INSERT OR UPDATE ON public.wards
FOR EACH ROW EXECUTE FUNCTION public.pwm_sync_ward_to_boundary();

-- 3. Strict grants & RLS for ward_boundaries.
REVOKE ALL ON public.ward_boundaries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ward_boundaries TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.ward_boundaries TO authenticated;
GRANT ALL ON public.ward_boundaries TO service_role;

ALTER TABLE public.ward_boundaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ward_boundaries_read_authorized ON public.ward_boundaries;
DROP POLICY IF EXISTS ward_boundaries_insert_scoped ON public.ward_boundaries;
DROP POLICY IF EXISTS ward_boundaries_update_scoped ON public.ward_boundaries;
DROP POLICY IF EXISTS ward_boundaries_delete_super ON public.ward_boundaries;

CREATE POLICY ward_boundaries_read_authorized
ON public.ward_boundaries FOR SELECT TO anon, authenticated
USING (
  is_active = true
  OR public.pwm_can_manage_ward(ward_id)
);

CREATE POLICY ward_boundaries_insert_scoped
ON public.ward_boundaries FOR INSERT TO authenticated
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY ward_boundaries_update_scoped
ON public.ward_boundaries FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(ward_id))
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY ward_boundaries_delete_super
ON public.ward_boundaries FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

-- 4. Super Admin ward activation / deactivation RPC (never deletes historical records).
CREATE OR REPLACE FUNCTION public.pwm_super_admin_set_ward_active(
  target_ward_id uuid,
  active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  ward_label text;
BEGIN
  IF NOT public.pwm_is_super_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Only a Super Admin can activate or deactivate municipal wards';
  END IF;

  SELECT 'Ward ' || ward_number || ' · ' || ward_name
  INTO ward_label
  FROM public.wards
  WHERE id = target_ward_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Ward not found';
  END IF;

  UPDATE public.wards
  SET is_active = active,
      deactivated_at = CASE WHEN active THEN NULL ELSE now() END
  WHERE id = target_ward_id;

  UPDATE public.ward_boundaries
  SET is_active = active,
      updated_by = auth.uid()
  WHERE ward_id = target_ward_id;

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(),
    CASE WHEN active THEN 'ward_activated' ELSE 'ward_deactivated' END,
    'ward',
    target_ward_id,
    pg_catalog.jsonb_build_object(
      'ward_id', target_ward_id,
      'ward_label', ward_label,
      'is_active', active
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_super_admin_set_ward_active(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pwm_super_admin_set_ward_active(uuid, boolean) TO authenticated;

-- 5. Update GPS coordinate ward detection to read active ward_boundaries + wards only.
CREATE OR REPLACE FUNCTION public.pwm_detect_ward_from_coordinates(
  lat double precision,
  lng double precision
)
RETURNS TABLE (
  ward_id uuid,
  ward_number integer,
  ward_name text,
  match_method text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF lat IS NULL OR lng IS NULL OR lat NOT BETWEEN -90 AND 90 OR lng NOT BETWEEN -180 AND 180 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT w.id, w.ward_number, w.ward_name, 'polygon'::text
  FROM public.wards AS w
  LEFT JOIN public.ward_boundaries AS wb ON wb.ward_id = w.id
  WHERE w.is_active = true
    AND COALESCE(wb.is_active, true) = true
    AND COALESCE(wb.boundary_geojson, w.boundary_geojson) IS NOT NULL
    AND public.pwm_point_in_geojson(lat, lng, COALESCE(wb.boundary_geojson, w.boundary_geojson))
  ORDER BY w.ward_number ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT w.id, w.ward_number, w.ward_name, 'radius'::text
  FROM public.wards AS w
  LEFT JOIN public.ward_boundaries AS wb ON wb.ward_id = w.id
  WHERE w.is_active = true
    AND COALESCE(wb.is_active, true) = true
    AND COALESCE(wb.center_lat, w.center_lat) IS NOT NULL
    AND COALESCE(wb.center_lng, w.center_lng) IS NOT NULL
    AND public.pwm_haversine_meters(
      lat, lng,
      COALESCE(wb.center_lat, w.center_lat),
      COALESCE(wb.center_lng, w.center_lng)
    ) <= COALESCE(wb.radius_meters, w.radius_meters, 2000)::double precision
  ORDER BY public.pwm_haversine_meters(
    lat, lng,
    COALESCE(wb.center_lat, w.center_lat),
    COALESCE(wb.center_lng, w.center_lng)
  ) ASC
  LIMIT 1;
END;
$function$;

-- 6. Prevent citizens from newly choosing a deactivated ward in pwm_citizen_set_ward.
CREATE OR REPLACE FUNCTION public.pwm_citizen_set_ward(target_ward_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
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

  UPDATE public.profiles
  SET ward_id = target_ward_id
  WHERE id = auth.uid();
END;
$function$;

COMMIT;

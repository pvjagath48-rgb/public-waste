BEGIN;

-- 1. Smart dustbins & QR bin infrastructure.
CREATE TABLE IF NOT EXISTS public.smart_bins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bin_code text NOT NULL UNIQUE CHECK (char_length(btrim(bin_code)) BETWEEN 2 AND 64),
  qr_token text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  ward_id uuid NOT NULL REFERENCES public.wards (id) ON DELETE RESTRICT,
  location_name text NOT NULL CHECK (char_length(btrim(location_name)) BETWEEN 2 AND 200),
  latitude double precision,
  longitude double precision,
  bin_type text NOT NULL DEFAULT 'mixed'
    CHECK (bin_type IN ('organic', 'recyclable', 'plastic', 'hazardous', 'mixed', 'e_waste')),
  capacity_liters integer NOT NULL DEFAULT 240 CHECK (capacity_liters BETWEEN 20 AND 50000),
  fill_level_percent numeric(5, 2)
    CHECK (fill_level_percent IS NULL OR fill_level_percent BETWEEN 0 AND 100),
  battery_percent numeric(5, 2)
    CHECK (battery_percent IS NULL OR battery_percent BETWEEN 0 AND 100),
  sensor_status text NOT NULL DEFAULT 'unconfigured'
    CHECK (sensor_status IN ('unconfigured', 'online', 'offline', 'maintenance')),
  last_telemetry_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT smart_bins_coordinates_pair_check
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CONSTRAINT smart_bins_lat_range_check
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT smart_bins_lng_range_check
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);

CREATE INDEX IF NOT EXISTS smart_bins_ward_idx ON public.smart_bins (ward_id, is_active);

CREATE TRIGGER pwm_smart_bins_set_updated_at
BEFORE UPDATE ON public.smart_bins
FOR EACH ROW EXECUTE FUNCTION public.pwm_set_updated_at();

CREATE TABLE IF NOT EXISTS public.smart_bin_telemetry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bin_id uuid NOT NULL REFERENCES public.smart_bins (id) ON DELETE CASCADE,
  fill_level_percent numeric(5, 2) NOT NULL CHECK (fill_level_percent BETWEEN 0 AND 100),
  battery_percent numeric(5, 2) CHECK (battery_percent IS NULL OR battery_percent BETWEEN 0 AND 100),
  temperature_c numeric(5, 2),
  raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(raw_payload) = 'object'),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS smart_bin_telemetry_bin_recorded_idx
  ON public.smart_bin_telemetry (bin_id, recorded_at DESC);

-- 2. Extend complaints with GPS accuracy, ward verification, AI tags, duplicate ref, QR bin ref.
ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS location_accuracy_m double precision,
  ADD COLUMN IF NOT EXISTS ward_match_method text NOT NULL DEFAULT 'profile_default',
  ADD COLUMN IF NOT EXISTS ward_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_suggested_category text,
  ADD COLUMN IF NOT EXISTS ai_confidence numeric(4, 3),
  ADD COLUMN IF NOT EXISTS ai_waste_tags text[],
  ADD COLUMN IF NOT EXISTS duplicate_of_complaint_id uuid REFERENCES public.complaints (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS qr_bin_id uuid REFERENCES public.smart_bins (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_channel text NOT NULL DEFAULT 'web';

ALTER TABLE public.complaints
  DROP CONSTRAINT IF EXISTS complaints_accuracy_check,
  ADD CONSTRAINT complaints_accuracy_check
    CHECK (location_accuracy_m IS NULL OR (location_accuracy_m >= 0 AND location_accuracy_m <= 100000)),
  DROP CONSTRAINT IF EXISTS complaints_ward_match_method_check,
  ADD CONSTRAINT complaints_ward_match_method_check
    CHECK (ward_match_method IN ('gps_boundary', 'manual', 'profile_default', 'qr_bin', 'admin_verified')),
  DROP CONSTRAINT IF EXISTS complaints_ai_confidence_check,
  ADD CONSTRAINT complaints_ai_confidence_check
    CHECK (ai_confidence IS NULL OR ai_confidence BETWEEN 0 AND 1),
  DROP CONSTRAINT IF EXISTS complaints_source_channel_check,
  ADD CONSTRAINT complaints_source_channel_check
    CHECK (source_channel IN ('web', 'qr', 'pwa', 'mobile'));

CREATE INDEX IF NOT EXISTS complaints_geo_created_idx
  ON public.complaints (latitude, longitude, created_at DESC)
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

GRANT INSERT (
  citizen_id, category_id, ward_id, title, description,
  latitude, longitude, address, location_accuracy_m, ward_match_method,
  ai_suggested_category, ai_confidence, ai_waste_tags,
  duplicate_of_complaint_id, qr_bin_id, source_channel
) ON public.complaints TO authenticated;

-- 3. Worker live GPS locations table (opt-in consent gated).
CREATE TABLE IF NOT EXISTS public.worker_locations (
  worker_id uuid PRIMARY KEY REFERENCES public.workers (id) ON DELETE CASCADE,
  is_sharing_enabled boolean NOT NULL DEFAULT false,
  consent_granted_at timestamptz,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision,
  heading double precision,
  speed_mps double precision,
  last_updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT worker_locations_coords_pair_check
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CONSTRAINT worker_locations_lat_check
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT worker_locations_lng_check
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  CONSTRAINT worker_locations_accuracy_check
    CHECK (accuracy_meters IS NULL OR (accuracy_meters >= 0 AND accuracy_meters <= 100000))
);

CREATE TRIGGER pwm_worker_locations_set_updated_at
BEFORE UPDATE ON public.worker_locations
FOR EACH ROW EXECUTE FUNCTION public.pwm_set_updated_at();

-- 4. RLS & Grants for smart_bins, smart_bin_telemetry, worker_locations.
REVOKE ALL ON public.smart_bins, public.smart_bin_telemetry, public.worker_locations
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.smart_bins TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.smart_bins TO authenticated;
GRANT SELECT ON public.smart_bin_telemetry TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.worker_locations TO authenticated;

GRANT ALL ON public.smart_bins, public.smart_bin_telemetry, public.worker_locations TO service_role;

ALTER TABLE public.smart_bins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_bin_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_locations ENABLE ROW LEVEL SECURITY;

CREATE POLICY smart_bins_read_active_or_admin
ON public.smart_bins FOR SELECT TO anon, authenticated
USING (is_active = true OR public.pwm_can_manage_ward(ward_id));

CREATE POLICY smart_bins_admin_insert
ON public.smart_bins FOR INSERT TO authenticated
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY smart_bins_admin_update
ON public.smart_bins FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(ward_id))
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY smart_bins_super_delete
ON public.smart_bins FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

CREATE POLICY smart_bin_telemetry_read_scoped
ON public.smart_bin_telemetry FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.smart_bins AS b
    WHERE b.id = bin_id
      AND public.pwm_can_manage_ward(b.ward_id)
  )
);

CREATE POLICY worker_locations_read_scoped
ON public.worker_locations FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
  OR (
    is_sharing_enabled = true
    AND (
      public.pwm_is_super_admin()
      OR (
        public.pwm_is_active_ward_admin()
        AND EXISTS (
          SELECT 1
          FROM public.workers AS w
          WHERE w.id = worker_id
            AND public.pwm_can_manage_ward(w.ward_id)
        )
      )
    )
  )
);

CREATE POLICY worker_locations_write_own
ON public.worker_locations FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

-- 5. Point-in-polygon & ward boundary detection functions in PostgreSQL.
CREATE OR REPLACE FUNCTION public.pwm_point_in_ring(
  lat double precision,
  lng double precision,
  ring jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
DECLARE
  n integer;
  i integer;
  j integer;
  xi double precision;
  yi double precision;
  xj double precision;
  yj double precision;
  inside boolean := false;
  intersect_edge boolean;
BEGIN
  IF ring IS NULL OR pg_catalog.jsonb_typeof(ring) <> 'array' THEN
    RETURN false;
  END IF;

  n := pg_catalog.jsonb_array_length(ring);
  IF n < 3 THEN
    RETURN false;
  END IF;

  j := n - 1;
  FOR i IN 0..(n - 1) LOOP
    xi := (ring -> i ->> 0)::double precision;
    yi := (ring -> i ->> 1)::double precision;
    xj := (ring -> j ->> 0)::double precision;
    yj := (ring -> j ->> 1)::double precision;

    intersect_edge := ((yi > lat) <> (yj > lat))
      AND (lng < (xj - xi) * (lat - yi) / NULLIF(yj - yi, 0) + xi);
    IF intersect_edge THEN
      inside := NOT inside;
    END IF;
    j := i;
  END LOOP;

  RETURN inside;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_point_in_polygon_rings(
  lat double precision,
  lng double precision,
  rings jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
DECLARE
  ring_count integer;
  idx integer;
BEGIN
  IF rings IS NULL OR pg_catalog.jsonb_typeof(rings) <> 'array' THEN
    RETURN false;
  END IF;
  ring_count := pg_catalog.jsonb_array_length(rings);
  IF ring_count = 0 THEN
    RETURN false;
  END IF;
  IF NOT public.pwm_point_in_ring(lat, lng, rings -> 0) THEN
    RETURN false;
  END IF;
  FOR idx IN 1..(ring_count - 1) LOOP
    IF public.pwm_point_in_ring(lat, lng, rings -> idx) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_point_in_geojson(
  lat double precision,
  lng double precision,
  geojson jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
DECLARE
  geom jsonb;
  gtype text;
  coords jsonb;
  poly_count integer;
  idx integer;
BEGIN
  IF geojson IS NULL OR pg_catalog.jsonb_typeof(geojson) <> 'object' THEN
    RETURN false;
  END IF;

  geom := CASE
    WHEN geojson ->> 'type' = 'Feature' THEN geojson -> 'geometry'
    ELSE geojson
  END;

  IF geom IS NULL OR pg_catalog.jsonb_typeof(geom) <> 'object' THEN
    RETURN false;
  END IF;

  gtype := geom ->> 'type';
  coords := geom -> 'coordinates';

  IF gtype = 'Polygon' THEN
    RETURN public.pwm_point_in_polygon_rings(lat, lng, coords);
  ELSIF gtype = 'MultiPolygon' AND pg_catalog.jsonb_typeof(coords) = 'array' THEN
    poly_count := pg_catalog.jsonb_array_length(coords);
    FOR idx IN 0..(poly_count - 1) LOOP
      IF public.pwm_point_in_polygon_rings(lat, lng, coords -> idx) THEN
        RETURN true;
      END IF;
    END LOOP;
  END IF;

  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_haversine_meters(
  lat1 double precision,
  lng1 double precision,
  lat2 double precision,
  lng2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT 6371000.0 * 2.0 * pg_catalog.asin(
    pg_catalog.sqrt(
      pg_catalog.least(
        1.0::double precision,
        pg_catalog.power(pg_catalog.sin(pg_catalog.radians(lat2 - lat1) / 2.0), 2)
        + pg_catalog.cos(pg_catalog.radians(lat1))
          * pg_catalog.cos(pg_catalog.radians(lat2))
          * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(lng2 - lng1) / 2.0), 2)
      )
    )
  );
$function$;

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

  -- First try exact GeoJSON Polygon / MultiPolygon boundary match.
  RETURN QUERY
  SELECT w.id, w.ward_number, w.ward_name, 'polygon'::text
  FROM public.wards AS w
  WHERE w.boundary_geojson IS NOT NULL
    AND public.pwm_point_in_geojson(lat, lng, w.boundary_geojson)
  ORDER BY w.ward_number ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN;
  END IF;

  -- Fallback: nearest configured ward circular geofence (center_lat/lng + radius_meters).
  RETURN QUERY
  SELECT w.id, w.ward_number, w.ward_name, 'radius'::text
  FROM public.wards AS w
  WHERE w.center_lat IS NOT NULL
    AND w.center_lng IS NOT NULL
    AND public.pwm_haversine_meters(lat, lng, w.center_lat, w.center_lng)
      <= COALESCE(w.radius_meters, 2000)::double precision
  ORDER BY public.pwm_haversine_meters(lat, lng, w.center_lat, w.center_lng) ASC
  LIMIT 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_complaints_auto_ward()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  matched_ward_id uuid;
BEGIN
  IF NEW.qr_bin_id IS NOT NULL THEN
    SELECT b.ward_id INTO matched_ward_id
    FROM public.smart_bins AS b
    WHERE b.id = NEW.qr_bin_id;

    IF FOUND THEN
      NEW.ward_id := matched_ward_id;
      NEW.ward_match_method := 'qr_bin';
      NEW.ward_verified := true;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL
    AND NEW.ward_match_method <> 'manual' THEN
    SELECT d.ward_id INTO matched_ward_id
    FROM public.pwm_detect_ward_from_coordinates(NEW.latitude, NEW.longitude) AS d
    LIMIT 1;

    IF matched_ward_id IS NOT NULL THEN
      NEW.ward_id := matched_ward_id;
      NEW.ward_match_method := 'gps_boundary';
      NEW.ward_verified := true;
      RETURN NEW;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_complaints_auto_ward_trigger ON public.complaints;
CREATE TRIGGER pwm_complaints_auto_ward_trigger
BEFORE INSERT ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.pwm_complaints_auto_ward();

-- Update pwm_admin_update_complaint_ward to mark ward_verified = true & ward_match_method = 'admin_verified'.
CREATE OR REPLACE FUNCTION public.pwm_admin_update_complaint_ward(
  target_complaint_id uuid,
  target_ward_id uuid,
  verification_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  old_ward_id uuid;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wards WHERE id = target_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Target ward not found';
  END IF;

  SELECT ward_id INTO old_ward_id
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(old_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to verify or move complaints in this ward';
  END IF;

  UPDATE public.complaints
  SET ward_id = target_ward_id,
      ward_verified = true,
      ward_match_method = 'admin_verified'
  WHERE id = target_complaint_id;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'complaint_ward_verified',
    'complaint',
    target_complaint_id,
    pg_catalog.jsonb_build_object(
      'ward_id', target_ward_id,
      'previous_ward_id', old_ward_id,
      'note', NULLIF(btrim(verification_note), '')
    )
  );
END;
$function$;

-- 6. Worker live location consent RPC.
CREATE OR REPLACE FUNCTION public.pwm_worker_update_location(
  sharing_enabled boolean,
  lat double precision DEFAULT NULL,
  lng double precision DEFAULT NULL,
  accuracy_m double precision DEFAULT NULL,
  heading_deg double precision DEFAULT NULL,
  speed_val double precision DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  target_worker_id uuid;
BEGIN
  IF NOT public.pwm_is_active_worker() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active worker account is required';
  END IF;

  SELECT w.id INTO target_worker_id
  FROM public.workers AS w
  WHERE w.profile_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Worker record not found';
  END IF;

  IF NOT sharing_enabled THEN
    INSERT INTO public.worker_locations (
      worker_id, is_sharing_enabled, latitude, longitude, accuracy_meters,
      heading, speed_mps, last_updated_at
    )
    VALUES (target_worker_id, false, NULL, NULL, NULL, NULL, NULL, pg_catalog.now())
    ON CONFLICT (worker_id) DO UPDATE
    SET is_sharing_enabled = false,
        latitude = NULL,
        longitude = NULL,
        accuracy_meters = NULL,
        heading = NULL,
        speed_mps = NULL,
        last_updated_at = pg_catalog.now();
    RETURN;
  END IF;

  IF lat IS NULL OR lng IS NULL OR lat NOT BETWEEN -90 AND 90 OR lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Valid GPS coordinates are required when live sharing is enabled';
  END IF;

  INSERT INTO public.worker_locations (
    worker_id, is_sharing_enabled, consent_granted_at,
    latitude, longitude, accuracy_meters, heading, speed_mps, last_updated_at
  )
  VALUES (
    target_worker_id, true, pg_catalog.now(),
    lat, lng, accuracy_m, heading_deg, speed_val, pg_catalog.now()
  )
  ON CONFLICT (worker_id) DO UPDATE
  SET is_sharing_enabled = true,
      consent_granted_at = COALESCE(public.worker_locations.consent_granted_at, pg_catalog.now()),
      latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude,
      accuracy_meters = EXCLUDED.accuracy_meters,
      heading = EXCLUDED.heading,
      speed_mps = EXCLUDED.speed_mps,
      last_updated_at = pg_catalog.now();
END;
$function$;

-- 7. Duplicate complaint detection (anonymized spatial + temporal check).
CREATE OR REPLACE FUNCTION public.pwm_check_duplicate_complaints(
  target_lat double precision,
  target_lng double precision,
  target_ward_id uuid DEFAULT NULL,
  target_category_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  complaint_number text,
  title text,
  status text,
  category_name text,
  distance_meters integer,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    c.id,
    c.complaint_number,
    c.title,
    c.status,
    COALESCE(wc.name, 'General') AS category_name,
    pg_catalog.round(
      public.pwm_haversine_meters(target_lat, target_lng, c.latitude, c.longitude)
    )::integer AS distance_meters,
    c.created_at
  FROM public.complaints AS c
  LEFT JOIN public.waste_categories AS wc ON wc.id = c.category_id
  WHERE public.pwm_is_active_user()
    AND target_lat IS NOT NULL
    AND target_lng IS NOT NULL
    AND c.latitude IS NOT NULL
    AND c.longitude IS NOT NULL
    AND c.status IN ('submitted', 'verified', 'assigned', 'in_progress')
    AND c.created_at >= pg_catalog.now() - interval '72 hours'
    AND (target_ward_id IS NULL OR c.ward_id = target_ward_id)
    AND (target_category_id IS NULL OR c.category_id = target_category_id)
    AND public.pwm_haversine_meters(target_lat, target_lng, c.latitude, c.longitude) <= 150.0
  ORDER BY distance_meters ASC, c.created_at DESC
  LIMIT 5;
$function$;

-- 8. QR bin lookup RPC (safe public/citizen lookup without leaking tokens).
CREATE OR REPLACE FUNCTION public.pwm_lookup_qr_bin(target_code text)
RETURNS TABLE (
  id uuid,
  bin_code text,
  ward_id uuid,
  ward_number integer,
  ward_name text,
  location_name text,
  latitude double precision,
  longitude double precision,
  bin_type text,
  fill_level_percent numeric,
  sensor_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    b.id,
    b.bin_code,
    b.ward_id,
    w.ward_number,
    w.ward_name,
    b.location_name,
    b.latitude,
    b.longitude,
    b.bin_type,
    b.fill_level_percent,
    b.sensor_status
  FROM public.smart_bins AS b
  JOIN public.wards AS w ON w.id = b.ward_id
  WHERE b.is_active = true
    AND (
      lower(btrim(b.bin_code)) = lower(btrim(target_code))
      OR b.qr_token = btrim(target_code)
    )
  LIMIT 1;
$function$;

-- 9. Admin bin telemetry recording RPC (for testing / authorized manual sensor update).
CREATE OR REPLACE FUNCTION public.pwm_admin_record_bin_telemetry(
  target_bin_id uuid,
  target_fill_level numeric,
  target_battery numeric DEFAULT NULL,
  target_temp numeric DEFAULT NULL,
  target_status text DEFAULT 'online'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  bin_ward_id uuid;
  bin_label text;
  bin_code_val text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required';
  END IF;

  SELECT ward_id, location_name, bin_code
  INTO bin_ward_id, bin_label, bin_code_val
  FROM public.smart_bins
  WHERE id = target_bin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Smart bin not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(bin_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to update bins in this ward';
  END IF;

  UPDATE public.smart_bins
  SET fill_level_percent = target_fill_level,
      battery_percent = COALESCE(target_battery, battery_percent),
      sensor_status = COALESCE(target_status, 'online'),
      last_telemetry_at = pg_catalog.now()
  WHERE id = target_bin_id;

  INSERT INTO public.smart_bin_telemetry (
    bin_id, fill_level_percent, battery_percent, temperature_c, raw_payload
  )
  VALUES (
    target_bin_id, target_fill_level, target_battery, target_temp,
    pg_catalog.jsonb_build_object('source', 'admin_manual_check', 'actor_id', auth.uid())
  );

  IF target_fill_level >= 85 THEN
    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT DISTINCT p.id,
      'Smart bin overflow alert',
      'Bin ' || bin_code_val || ' (' || bin_label || ') reached '
        || pg_catalog.round(target_fill_level)::text || '% capacity.',
      'smart_bin_alert'
    FROM public.profiles AS p
    LEFT JOIN public.ward_admins AS wa ON wa.profile_id = p.id
    WHERE p.account_status = 'active'
      AND (
        p.role IN ('super_admin', 'admin')
        OR (p.role = 'ward_admin' AND wa.ward_id = bin_ward_id)
      );
  END IF;
END;
$function$;

-- 10. Ward cleanliness ranking RPC computed strictly from real Supabase records.
CREATE OR REPLACE FUNCTION public.pwm_get_ward_cleanliness_ranking()
RETURNS TABLE (
  ward_id uuid,
  ward_number integer,
  ward_name text,
  total_complaints bigint,
  resolved_complaints bigint,
  pending_complaints bigint,
  urgent_open_complaints bigint,
  collected_kg numeric,
  avg_rating numeric,
  rating_count bigint,
  cleanliness_score numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH complaint_agg AS (
    SELECT
      c.ward_id,
      count(*) AS total_complaints,
      count(*) FILTER (WHERE c.status = 'resolved') AS resolved_complaints,
      count(*) FILTER (WHERE c.status IN ('submitted', 'verified', 'assigned', 'in_progress')) AS pending_complaints,
      count(*) FILTER (WHERE c.status IN ('submitted', 'verified', 'assigned', 'in_progress') AND c.priority = 'urgent') AS urgent_open_complaints
    FROM public.complaints AS c
    GROUP BY c.ward_id
  ),
  collection_agg AS (
    SELECT
      c.ward_id,
      COALESCE(SUM(
        CASE
          WHEN r.quantity_unit = 'kg' THEN r.waste_quantity
          WHEN r.quantity_unit = 'tonne' THEN r.waste_quantity * 1000
          ELSE 0
        END
      ), 0) AS collected_kg
    FROM public.collection_records AS r
    JOIN public.collection_tasks AS t ON t.id = r.task_id
    JOIN public.complaints AS c ON c.id = t.complaint_id
    GROUP BY c.ward_id
  ),
  rating_agg AS (
    SELECT
      c.ward_id,
      AVG(f.rating)::numeric(4, 2) AS avg_rating,
      count(*) AS rating_count
    FROM public.feedback AS f
    JOIN public.complaints AS c ON c.id = f.complaint_id
    GROUP BY c.ward_id
  )
  SELECT
    w.id AS ward_id,
    w.ward_number,
    w.ward_name,
    COALESCE(ca.total_complaints, 0) AS total_complaints,
    COALESCE(ca.resolved_complaints, 0) AS resolved_complaints,
    COALESCE(ca.pending_complaints, 0) AS pending_complaints,
    COALESCE(ca.urgent_open_complaints, 0) AS urgent_open_complaints,
    COALESCE(col.collected_kg, 0) AS collected_kg,
    ra.avg_rating,
    COALESCE(ra.rating_count, 0) AS rating_count,
    CASE
      WHEN COALESCE(ca.total_complaints, 0) = 0 THEN NULL
      ELSE GREATEST(
        0,
        LEAST(
          100,
          ROUND(
            (COALESCE(ca.resolved_complaints, 0)::numeric / ca.total_complaints::numeric) * 70.0
            + COALESCE((ra.avg_rating / 5.0) * 30.0, 15.0)
            - (COALESCE(ca.urgent_open_complaints, 0)::numeric * 5.0),
            1
          )
        )
      )
    END AS cleanliness_score
  FROM public.wards AS w
  LEFT JOIN complaint_agg AS ca ON ca.ward_id = w.id
  LEFT JOIN collection_agg AS col ON col.ward_id = w.id
  LEFT JOIN rating_agg AS ra ON ra.ward_id = w.id
  ORDER BY cleanliness_score DESC NULLS LAST, w.ward_number ASC;
$function$;

REVOKE ALL ON FUNCTION public.pwm_detect_ward_from_coordinates(double precision, double precision) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pwm_complaints_auto_ward() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pwm_worker_update_location(boolean, double precision, double precision, double precision, double precision, double precision) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_check_duplicate_complaints(double precision, double precision, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_lookup_qr_bin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pwm_admin_record_bin_telemetry(uuid, numeric, numeric, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_get_ward_cleanliness_ranking() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.pwm_detect_ward_from_coordinates(double precision, double precision) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_worker_update_location(boolean, double precision, double precision, double precision, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_check_duplicate_complaints(double precision, double precision, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_lookup_qr_bin(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_record_bin_telemetry(uuid, numeric, numeric, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_get_ward_cleanliness_ranking() TO authenticated;

-- 11. Compatibility views preserving RLS via security_invoker.
CREATE OR REPLACE VIEW public.worker_assignments
WITH (security_invoker = true) AS
SELECT
  id,
  complaint_id,
  worker_id,
  assigned_by,
  task_status,
  assigned_at,
  started_at,
  completed_at,
  updated_at
FROM public.collection_tasks;

CREATE OR REPLACE VIEW public.audit_logs
WITH (security_invoker = true) AS
SELECT
  id,
  actor_id,
  action,
  entity_type,
  entity_id,
  metadata,
  created_at
FROM public.activity_logs;

GRANT SELECT ON public.worker_assignments, public.audit_logs TO authenticated;

-- 12. Enable Realtime on worker_locations and smart_bins.
DO $migration$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'worker_locations') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.worker_locations;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'smart_bins') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.smart_bins;
    END IF;
  END IF;
END;
$migration$;

COMMIT;

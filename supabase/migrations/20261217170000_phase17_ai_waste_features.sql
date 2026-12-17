BEGIN;

-- Expand duplicate detection from proximity-only to proximity + time + category
-- + explainable title/description token similarity. Image similarity remains an
-- explicit false value until a configured image-embedding service is deployed.
DROP FUNCTION IF EXISTS public.pwm_check_duplicate_complaints(double precision, double precision, uuid, uuid);

CREATE OR REPLACE FUNCTION public.pwm_check_duplicate_complaints(
  target_lat double precision,
  target_lng double precision,
  target_ward_id uuid DEFAULT NULL,
  target_category_id uuid DEFAULT NULL,
  target_title text DEFAULT NULL,
  target_description text DEFAULT NULL,
  target_incident_at timestamptz DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  complaint_number text,
  title text,
  description text,
  status text,
  category_name text,
  distance_meters integer,
  similarity_score numeric,
  image_similarity_available boolean,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH target_words AS (
    SELECT DISTINCT word
    FROM pg_catalog.unnest(
      pg_catalog.regexp_split_to_array(
        lower(coalesce(target_title, '') || ' ' || coalesce(target_description, '')),
        '[^a-z0-9]+'
      )
    ) AS word
    WHERE length(word) >= 3
  ), candidates AS (
    SELECT c.*,
      public.pwm_haversine_meters(target_lat, target_lng, c.latitude, c.longitude) AS distance_m,
      COALESCE(wc.name, 'General') AS category_label
    FROM public.complaints AS c
    LEFT JOIN public.waste_categories AS wc ON wc.id = c.category_id
    WHERE public.pwm_is_active_user()
      AND target_lat IS NOT NULL AND target_lng IS NOT NULL
      AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
      AND c.status IN ('submitted', 'verified', 'assigned', 'in_progress')
      AND c.created_at >= COALESCE(target_incident_at, pg_catalog.now()) - interval '72 hours'
      AND c.created_at <= COALESCE(target_incident_at, pg_catalog.now()) + interval '1 day'
      AND (target_ward_id IS NULL OR c.ward_id = target_ward_id)
      AND (target_category_id IS NULL OR c.category_id = target_category_id)
      AND public.pwm_haversine_meters(target_lat, target_lng, c.latitude, c.longitude) <= 150.0
  )
  SELECT c.id, c.complaint_number, c.title, c.description, c.status,
    c.category_label,
    pg_catalog.round(c.distance_m)::integer,
    round((
      SELECT count(*)::numeric
      FROM target_words AS tw
      WHERE lower(c.title || ' ' || c.description) LIKE '%' || tw.word || '%'
    ) / greatest((SELECT count(*) FROM target_words), 1), 3),
    false,
    c.created_at
  FROM candidates AS c
  ORDER BY c.distance_m ASC, c.created_at DESC
  LIMIT 10;
$function$;

REVOKE ALL ON FUNCTION public.pwm_check_duplicate_complaints(
  double precision, double precision, uuid, uuid, text, text, timestamptz
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pwm_check_duplicate_complaints(
  double precision, double precision, uuid, uuid, text, text, timestamptz
) TO authenticated;

COMMIT;

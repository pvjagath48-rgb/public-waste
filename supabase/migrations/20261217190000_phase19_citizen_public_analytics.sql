BEGIN;

CREATE OR REPLACE FUNCTION public.pwm_get_citizen_ward_statistics()
RETURNS TABLE (
  ward_number integer,
  ward_name text,
  complaints_30d bigint,
  resolved_30d bigint,
  collected_kg numeric,
  cleanliness_score numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH citizen_ward AS (
    SELECT p.ward_id
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND p.role = 'citizen'
      AND p.account_status = 'active'
  ),
  complaints AS (
    SELECT c.*
    FROM public.complaints AS c
    JOIN citizen_ward AS cw ON cw.ward_id = c.ward_id
    WHERE c.created_at >= now() - interval '30 days'
  ),
  collected AS (
    SELECT COALESCE(sum(CASE
      WHEN r.quantity_unit = 'kg' THEN r.waste_quantity
      WHEN r.quantity_unit = 'tonne' THEN r.waste_quantity * 1000
      ELSE 0
    END), 0) AS kg
    FROM public.collection_records AS r
    JOIN public.collection_tasks AS t ON t.id = r.task_id
    JOIN public.complaints AS c ON c.id = t.complaint_id
    JOIN citizen_ward AS cw ON cw.ward_id = c.ward_id
    WHERE r.created_at >= now() - interval '30 days'
  )
  SELECT w.ward_number, w.ward_name,
    (SELECT count(*) FROM complaints),
    (SELECT count(*) FROM complaints WHERE status = 'resolved'),
    (SELECT kg FROM collected),
    CASE WHEN (SELECT count(*) FROM complaints) = 0 THEN NULL
      ELSE round(((SELECT count(*) FROM complaints WHERE status = 'resolved')::numeric /
        (SELECT count(*) FROM complaints) * 100), 1)
    END
  FROM public.wards AS w
  JOIN citizen_ward AS cw ON cw.ward_id = w.id;
$function$;

REVOKE ALL ON FUNCTION public.pwm_get_citizen_ward_statistics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pwm_get_citizen_ward_statistics() TO authenticated;

COMMIT;

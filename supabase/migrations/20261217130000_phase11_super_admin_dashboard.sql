BEGIN;

-- Phase 11: one scoped, read-only aggregation for the Super Admin command center.
-- The browser receives aggregates and bounded map/activity rows instead of loading
-- the underlying municipal tables and calculating statistics client-side.
CREATE OR REPLACE FUNCTION public.pwm_get_super_admin_dashboard(
  from_date date,
  to_date date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.pwm_is_super_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Super Admin access is required for the municipal dashboard';
  END IF;

  IF from_date IS NULL OR to_date IS NULL OR from_date > to_date THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'A valid dashboard date range is required';
  END IF;

  WITH scoped_complaints AS (
    SELECT c.*
    FROM public.complaints AS c
    WHERE c.created_at >= from_date::timestamptz
      AND c.created_at < (to_date + 1)::timestamptz
  ),
  scoped_tasks AS (
    SELECT t.*
    FROM public.collection_tasks AS t
    WHERE t.assigned_at >= from_date::timestamptz
      AND t.assigned_at < (to_date + 1)::timestamptz
  ),
  scoped_records AS (
    SELECT r.*, t.worker_id, t.complaint_id, t.completed_at
    FROM public.collection_records AS r
    JOIN public.collection_tasks AS t ON t.id = r.task_id
    WHERE r.created_at >= from_date::timestamptz
      AND r.created_at < (to_date + 1)::timestamptz
  ),
  summary AS (
    SELECT
      (SELECT count(*) FROM public.wards WHERE is_active = true) AS total_wards,
      (SELECT count(*) FROM public.profiles WHERE role = 'citizen' AND account_status = 'active') AS total_citizens,
      (SELECT count(*)
       FROM public.workers AS w
       JOIN public.profiles AS p ON p.id = w.profile_id
       WHERE p.role = 'worker' AND p.account_status = 'active') AS total_workers,
      (SELECT count(*) FROM scoped_complaints) AS total_complaints,
      (SELECT count(*) FROM scoped_complaints
       WHERE status IN ('submitted', 'under_review', 'reopened')) AS pending_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'verified') AS verified_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'assigned') AS assigned_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'in_progress') AS in_progress_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'resolved') AS resolved_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'rejected') AS rejected_complaints,
      (SELECT count(*) FROM public.workers AS w
       JOIN public.profiles AS p ON p.id = w.profile_id
       WHERE p.role = 'worker' AND p.account_status = 'active'
         AND w.availability_status <> 'on_leave') AS active_workers,
      (SELECT count(*) FROM scoped_records) AS collection_records,
      (SELECT coalesce(sum(
        CASE r.quantity_unit
          WHEN 'kg' THEN r.waste_quantity
          WHEN 'tonne' THEN r.waste_quantity * 1000
          ELSE 0
        END
      ), 0) FROM scoped_records AS r) AS total_waste_collected_kg,
      (SELECT count(*) FROM scoped_records
       WHERE quantity_unit NOT IN ('kg', 'tonne')) AS mixed_unit_records
  ),
  ward_rows AS (
    SELECT
      w.id AS ward_id,
      w.ward_number,
      w.ward_name,
      (SELECT count(*) FROM public.profiles AS p
       WHERE p.ward_id = w.id AND p.role = 'citizen' AND p.account_status = 'active') AS citizens,
      (SELECT count(*) FROM public.workers AS worker
       JOIN public.profiles AS p ON p.id = worker.profile_id
       WHERE worker.ward_id = w.id AND p.role = 'worker' AND p.account_status = 'active') AS workers,
      (SELECT count(*) FROM scoped_complaints AS c WHERE c.ward_id = w.id) AS complaints,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.ward_id = w.id AND c.status IN ('submitted', 'under_review', 'reopened')) AS pending,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.ward_id = w.id AND c.status = 'verified') AS verified,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.ward_id = w.id AND c.status = 'assigned') AS assigned,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.ward_id = w.id AND c.status = 'in_progress') AS in_progress,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.ward_id = w.id AND c.status = 'resolved') AS resolved,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.ward_id = w.id AND c.status = 'rejected') AS rejected,
      (SELECT count(*) FROM scoped_records AS r
       JOIN public.complaints AS c ON c.id = r.complaint_id
       WHERE c.ward_id = w.id) AS collection_records,
      (SELECT coalesce(sum(CASE r.quantity_unit
        WHEN 'kg' THEN r.waste_quantity
        WHEN 'tonne' THEN r.waste_quantity * 1000
        ELSE 0 END), 0)
       FROM scoped_records AS r
       JOIN public.complaints AS c ON c.id = r.complaint_id
       WHERE c.ward_id = w.id) AS collected_kg,
      w.center_lat,
      w.center_lng,
      w.boundary_geojson
    FROM public.wards AS w
    WHERE w.is_active = true
    ORDER BY w.ward_number
  ),
  monthly_rows AS (
    SELECT date_trunc('month', month_start)::date AS month,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE date_trunc('month', c.created_at) = month_start) AS complaints,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.status = 'resolved'
         AND date_trunc('month', c.created_at) = month_start) AS resolved,
      (SELECT count(*) FROM scoped_records AS r
       WHERE date_trunc('month', r.created_at) = month_start) AS collections
    FROM generate_series(
      date_trunc('month', from_date::timestamptz),
      date_trunc('month', to_date::timestamptz),
      interval '1 month'
    ) AS month_start
  ),
  category_rows AS (
    SELECT coalesce(category.name, 'Uncategorized') AS category, count(*) AS complaints
    FROM scoped_complaints AS c
    LEFT JOIN public.waste_categories AS category ON category.id = c.category_id
    GROUP BY coalesce(category.name, 'Uncategorized')
    ORDER BY complaints DESC, category
  ),
  worker_rows AS (
    SELECT w.id AS worker_id,
      coalesce(p.full_name, w.employee_number) AS worker,
      count(t.id) AS assigned,
      count(t.id) FILTER (WHERE t.task_status = 'completed') AS completed,
      coalesce(sum(CASE r.quantity_unit
        WHEN 'kg' THEN r.waste_quantity
        WHEN 'tonne' THEN r.waste_quantity * 1000
        ELSE 0 END), 0) AS collected_kg
    FROM public.workers AS w
    JOIN public.profiles AS p ON p.id = w.profile_id
    LEFT JOIN scoped_tasks AS t ON t.worker_id = w.id
    LEFT JOIN scoped_records AS r ON r.task_id = t.id
    WHERE p.role = 'worker' AND p.account_status = 'active'
    GROUP BY w.id, p.full_name, w.employee_number
    ORDER BY assigned DESC, worker
    LIMIT 100
  )
  SELECT jsonb_build_object(
    'from_date', from_date,
    'to_date', to_date,
    'summary', (SELECT to_jsonb(summary) FROM summary),
    'ward_comparison', coalesce((SELECT jsonb_agg(to_jsonb(ward_rows)) FROM ward_rows), '[]'::jsonb),
    'monthly_trends', coalesce((SELECT jsonb_agg(to_jsonb(monthly_rows) ORDER BY month) FROM monthly_rows), '[]'::jsonb),
    'category_breakdown', coalesce((SELECT jsonb_agg(to_jsonb(category_rows)) FROM category_rows), '[]'::jsonb),
    'worker_performance', coalesce((SELECT jsonb_agg(to_jsonb(worker_rows)) FROM worker_rows), '[]'::jsonb),
    'complaint_points', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', point.id,
        'complaint_number', point.complaint_number,
        'latitude', point.latitude,
        'longitude', point.longitude,
        'status', point.status,
        'title', point.title,
        'ward', point.ward
      ) ORDER BY point.created_at DESC)
      FROM (
        SELECT c.id, c.complaint_number, c.latitude, c.longitude, c.status,
          c.title, c.created_at, w.ward_number || ' · ' || w.ward_name AS ward
        FROM scoped_complaints AS c
        JOIN public.wards AS w ON w.id = c.ward_id
        WHERE c.latitude IS NOT NULL AND c.longitude IS NOT NULL
        ORDER BY c.created_at DESC
        LIMIT 2000
      ) AS point
    ), '[]'::jsonb),
    'recent_activities', coalesce((
      SELECT jsonb_agg(to_jsonb(activity) ORDER BY activity.created_at DESC)
      FROM (
        SELECT id, actor_id, action, entity_type, entity_id, metadata, created_at
        FROM public.activity_logs
        ORDER BY created_at DESC
        LIMIT 25
      ) AS activity
    ), '[]'::jsonb),
    'recent_notifications', coalesce((
      SELECT jsonb_agg(to_jsonb(notification) ORDER BY notification.created_at DESC)
      FROM (
        SELECT id, title, message, notification_type, is_read, created_at
        FROM public.notifications
        WHERE user_id = auth.uid()
        ORDER BY created_at DESC
        LIMIT 25
      ) AS notification
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_get_super_admin_dashboard(date, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_get_super_admin_dashboard(date, date)
  TO authenticated;

CREATE INDEX IF NOT EXISTS complaints_created_ward_status_idx
  ON public.complaints (created_at, ward_id, status);
CREATE INDEX IF NOT EXISTS collection_records_created_task_idx
  ON public.collection_records (created_at, task_id);
CREATE INDEX IF NOT EXISTS activity_logs_created_at_idx
  ON public.activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_created_at_idx
  ON public.notifications (user_id, created_at DESC);

COMMIT;

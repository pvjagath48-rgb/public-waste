BEGIN;

-- Phase 12: Ward Admin dashboard. Scope is derived exclusively from the
-- authenticated user's ward_admins rows; no client-supplied ward identifier is
-- accepted by this function.
CREATE OR REPLACE FUNCTION public.pwm_get_ward_admin_dashboard(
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
  IF NOT public.pwm_is_active_ward_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Active Ward Admin access is required for this dashboard';
  END IF;

  IF from_date IS NULL OR to_date IS NULL OR from_date > to_date THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'A valid dashboard date range is required';
  END IF;

  WITH assigned_wards AS (
    SELECT w.id, w.ward_number, w.ward_name, w.center_lat, w.center_lng,
      w.boundary_geojson
    FROM public.wards AS w
    JOIN public.ward_admins AS wa ON wa.ward_id = w.id
    WHERE wa.profile_id = auth.uid()
      AND w.is_active = true
      AND public.pwm_can_manage_ward(w.id)
  ),
  scoped_complaints AS (
    SELECT c.*
    FROM public.complaints AS c
    JOIN assigned_wards AS aw ON aw.id = c.ward_id
    WHERE c.created_at >= from_date::timestamptz
      AND c.created_at < (to_date + 1)::timestamptz
  ),
  scoped_tasks AS (
    SELECT t.*
    FROM public.collection_tasks AS t
    JOIN scoped_complaints AS c ON c.id = t.complaint_id
  ),
  scoped_records AS (
    SELECT r.*, t.worker_id, t.complaint_id
    FROM public.collection_records AS r
    JOIN scoped_tasks AS t ON t.id = r.task_id
    WHERE r.created_at >= from_date::timestamptz
      AND r.created_at < (to_date + 1)::timestamptz
  ),
  summary AS (
    SELECT
      (SELECT count(*) FROM assigned_wards) AS total_wards,
      (SELECT count(*) FROM public.profiles AS p
       JOIN assigned_wards AS aw ON aw.id = p.ward_id
       WHERE p.role = 'citizen' AND p.account_status = 'active') AS total_citizens,
      (SELECT count(*) FROM public.workers AS worker
       JOIN public.profiles AS p ON p.id = worker.profile_id
       JOIN assigned_wards AS aw ON aw.id = worker.ward_id
       WHERE p.role = 'worker' AND p.account_status = 'active') AS total_workers,
      (SELECT count(*) FROM scoped_complaints) AS total_complaints,
      (SELECT count(*) FROM scoped_complaints
       WHERE status IN ('submitted', 'under_review', 'reopened')) AS pending_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'in_progress') AS in_progress_complaints,
      (SELECT count(*) FROM scoped_complaints WHERE status = 'resolved') AS resolved_complaints,
      (SELECT count(*) FROM scoped_tasks
       WHERE task_status IN ('assigned', 'in_progress')) AS assigned_tasks,
      (SELECT count(*) FROM scoped_tasks WHERE task_status = 'completed') AS completed_tasks,
      (SELECT count(*) FROM public.workers AS worker
       JOIN public.profiles AS p ON p.id = worker.profile_id
       JOIN assigned_wards AS aw ON aw.id = worker.ward_id
       WHERE p.role = 'worker' AND p.account_status = 'active'
         AND worker.availability_status <> 'on_leave') AS active_workers,
      (SELECT count(*) FROM scoped_records) AS collection_records,
      (SELECT coalesce(sum(CASE r.quantity_unit
        WHEN 'kg' THEN r.waste_quantity
        WHEN 'tonne' THEN r.waste_quantity * 1000
        ELSE 0 END), 0) FROM scoped_records AS r) AS collected_kg
  ),
  ward_rows AS (
    SELECT aw.id AS ward_id, aw.ward_number, aw.ward_name,
      (SELECT count(*) FROM public.profiles AS p
       WHERE p.ward_id = aw.id AND p.role = 'citizen' AND p.account_status = 'active') AS citizens,
      (SELECT count(*) FROM public.workers AS worker
       JOIN public.profiles AS p ON p.id = worker.profile_id
       WHERE worker.ward_id = aw.id AND p.role = 'worker' AND p.account_status = 'active') AS workers,
      (SELECT count(*) FROM scoped_complaints AS c WHERE c.ward_id = aw.id) AS complaints,
      (SELECT count(*) FROM scoped_complaints AS c WHERE c.ward_id = aw.id
       AND c.status IN ('submitted', 'under_review', 'reopened')) AS pending,
      (SELECT count(*) FROM scoped_complaints AS c WHERE c.ward_id = aw.id
       AND c.status = 'in_progress') AS in_progress,
      (SELECT count(*) FROM scoped_complaints AS c WHERE c.ward_id = aw.id
       AND c.status = 'resolved') AS resolved,
      (SELECT count(*) FROM scoped_tasks AS t JOIN scoped_complaints AS c ON c.id = t.complaint_id
       WHERE c.ward_id = aw.id AND t.task_status IN ('assigned', 'in_progress')) AS assigned_tasks,
      (SELECT count(*) FROM scoped_tasks AS t JOIN scoped_complaints AS c ON c.id = t.complaint_id
       WHERE c.ward_id = aw.id AND t.task_status = 'completed') AS completed_tasks,
      (SELECT coalesce(sum(CASE r.quantity_unit
        WHEN 'kg' THEN r.waste_quantity
        WHEN 'tonne' THEN r.waste_quantity * 1000
        ELSE 0 END), 0)
       FROM scoped_records AS r JOIN scoped_complaints AS c ON c.id = r.complaint_id
       WHERE c.ward_id = aw.id) AS collected_kg,
      aw.center_lat, aw.center_lng, aw.boundary_geojson
    FROM assigned_wards AS aw
    ORDER BY aw.ward_number
  ),
  worker_rows AS (
    SELECT worker.id AS worker_id,
      coalesce(profile.full_name, worker.employee_number) AS worker,
      count(task.id) AS assigned,
      count(task.id) FILTER (WHERE task.task_status = 'completed') AS completed,
      coalesce(sum(CASE record.quantity_unit
        WHEN 'kg' THEN record.waste_quantity
        WHEN 'tonne' THEN record.waste_quantity * 1000
        ELSE 0 END), 0) AS collected_kg
    FROM public.workers AS worker
    JOIN public.profiles AS profile ON profile.id = worker.profile_id
    JOIN assigned_wards AS aw ON aw.id = worker.ward_id
    LEFT JOIN scoped_tasks AS task ON task.worker_id = worker.id
    LEFT JOIN scoped_records AS record ON record.task_id = task.id
    WHERE profile.role = 'worker' AND profile.account_status = 'active'
    GROUP BY worker.id, profile.full_name, worker.employee_number
    ORDER BY assigned DESC, worker
    LIMIT 100
  ),
  monthly_rows AS (
    SELECT date_trunc('month', month_start)::date AS month,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE date_trunc('month', c.created_at) = month_start) AS complaints,
      (SELECT count(*) FROM scoped_complaints AS c
       WHERE c.status = 'resolved' AND date_trunc('month', c.created_at) = month_start) AS resolved,
      (SELECT count(*) FROM scoped_records AS r
       WHERE date_trunc('month', r.created_at) = month_start) AS collections
    FROM generate_series(
      date_trunc('month', from_date::timestamptz),
      date_trunc('month', to_date::timestamptz), interval '1 month'
    ) AS month_start
  )
  SELECT jsonb_build_object(
    'from_date', from_date,
    'to_date', to_date,
    'summary', (SELECT to_jsonb(summary) FROM summary),
    'assigned_wards', coalesce((SELECT jsonb_agg(to_jsonb(ward_rows) ORDER BY ward_number) FROM ward_rows), '[]'::jsonb),
    'monthly_trends', coalesce((SELECT jsonb_agg(to_jsonb(monthly_rows) ORDER BY month) FROM monthly_rows), '[]'::jsonb),
    'worker_performance', coalesce((SELECT jsonb_agg(to_jsonb(worker_rows) ORDER BY assigned DESC) FROM worker_rows), '[]'::jsonb),
    'complaint_points', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', point.id, 'complaint_number', point.complaint_number,
        'latitude', point.latitude, 'longitude', point.longitude,
        'status', point.status, 'title', point.title, 'ward', point.ward
      ) ORDER BY point.created_at DESC)
      FROM (
        SELECT c.id, c.complaint_number, c.latitude, c.longitude, c.status,
          c.title, c.created_at, aw.ward_number || ' · ' || aw.ward_name AS ward
        FROM scoped_complaints AS c JOIN assigned_wards AS aw ON aw.id = c.ward_id
        WHERE c.latitude IS NOT NULL AND c.longitude IS NOT NULL
        ORDER BY c.created_at DESC LIMIT 2000
      ) AS point
    ), '[]'::jsonb),
    'recent_activities', coalesce((
      SELECT jsonb_agg(to_jsonb(activity) ORDER BY activity.created_at DESC)
      FROM (
        SELECT log.id, log.actor_id, log.action, log.entity_type, log.entity_id,
          log.metadata, log.created_at
        FROM public.activity_logs AS log
        WHERE public.pwm_ward_admin_can_view_activity(
          log.actor_id, log.entity_type, log.entity_id, log.metadata
        )
        ORDER BY log.created_at DESC LIMIT 25
      ) AS activity
    ), '[]'::jsonb),
    'recent_notifications', coalesce((
      SELECT jsonb_agg(to_jsonb(notification) ORDER BY notification.created_at DESC)
      FROM (
        SELECT id, title, message, notification_type, is_read, created_at
        FROM public.notifications
        WHERE user_id = auth.uid()
        ORDER BY created_at DESC LIMIT 25
      ) AS notification
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_get_ward_admin_dashboard(date, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_get_ward_admin_dashboard(date, date)
  TO authenticated;

COMMIT;

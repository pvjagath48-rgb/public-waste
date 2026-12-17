BEGIN;

-- 1. Extend profiles.role to support super_admin and ward_admin while preserving legacy 'admin'.
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check,
  ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('citizen', 'worker', 'ward_admin', 'super_admin', 'admin'));

-- 2. Extend activity_logs entity_type to support ward_admin, smart_bin, worker_location.
ALTER TABLE public.activity_logs
  DROP CONSTRAINT IF EXISTS activity_logs_entity_type_check,
  ADD CONSTRAINT activity_logs_entity_type_check
    CHECK (entity_type IN (
      'profile', 'ward', 'ward_admin', 'waste_category', 'complaint', 'complaint_image',
      'worker', 'worker_location', 'collection_task', 'collection_record',
      'collection_schedule', 'notification', 'feedback', 'smart_bin'
    ));

-- 3. Extend notifications notification_type to support duplicate and smart bin alerts.
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check,
  ADD CONSTRAINT notifications_notification_type_check
    CHECK (notification_type IN (
      'complaint_update', 'task_assignment', 'schedule_update', 'system',
      'duplicate_alert', 'smart_bin_alert'
    ));

-- 4. Extend wards with municipal boundary GeoJSON, center coordinates, and metadata.
ALTER TABLE public.wards
  ADD COLUMN IF NOT EXISTS ward_code text,
  ADD COLUMN IF NOT EXISTS boundary_geojson jsonb,
  ADD COLUMN IF NOT EXISTS center_lat double precision,
  ADD COLUMN IF NOT EXISTS center_lng double precision,
  ADD COLUMN IF NOT EXISTS radius_meters integer,
  ADD COLUMN IF NOT EXISTS area_sq_km numeric(10, 3),
  ADD COLUMN IF NOT EXISTS population_estimate integer;

ALTER TABLE public.wards
  DROP CONSTRAINT IF EXISTS wards_center_pair_check,
  ADD CONSTRAINT wards_center_pair_check
    CHECK ((center_lat IS NULL) = (center_lng IS NULL)),
  DROP CONSTRAINT IF EXISTS wards_center_lat_check,
  ADD CONSTRAINT wards_center_lat_check
    CHECK (center_lat IS NULL OR center_lat BETWEEN -90 AND 90),
  DROP CONSTRAINT IF EXISTS wards_center_lng_check,
  ADD CONSTRAINT wards_center_lng_check
    CHECK (center_lng IS NULL OR center_lng BETWEEN -180 AND 180),
  DROP CONSTRAINT IF EXISTS wards_radius_check,
  ADD CONSTRAINT wards_radius_check
    CHECK (radius_meters IS NULL OR (radius_meters BETWEEN 50 AND 100000)),
  DROP CONSTRAINT IF EXISTS wards_boundary_geojson_check,
  ADD CONSTRAINT wards_boundary_geojson_check
    CHECK (
      boundary_geojson IS NULL
      OR (
        jsonb_typeof(boundary_geojson) = 'object'
        AND (boundary_geojson ->> 'type') IN ('Polygon', 'MultiPolygon', 'Feature')
      )
    );

CREATE UNIQUE INDEX IF NOT EXISTS wards_code_lower_unique
  ON public.wards (lower(btrim(ward_code)))
  WHERE ward_code IS NOT NULL AND btrim(ward_code) <> '';

-- 5. Ward administrators mapping table.
CREATE TABLE IF NOT EXISTS public.ward_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ward_id uuid NOT NULL REFERENCES public.wards (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ward_admins_ward_profile_unique UNIQUE (ward_id, profile_id)
);

CREATE INDEX IF NOT EXISTS ward_admins_profile_idx ON public.ward_admins (profile_id);
CREATE INDEX IF NOT EXISTS ward_admins_ward_idx ON public.ward_admins (ward_id);

-- 6. Extend workers and collection_schedules with ward / operational columns.
ALTER TABLE public.workers
  ADD COLUMN IF NOT EXISTS ward_id uuid REFERENCES public.wards (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS workers_ward_id_idx ON public.workers (ward_id);

ALTER TABLE public.collection_schedules
  ADD COLUMN IF NOT EXISTS assigned_worker_id uuid REFERENCES public.workers (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS vehicle_number text,
  ADD COLUMN IF NOT EXISTS route_notes text;

CREATE INDEX IF NOT EXISTS collection_schedules_worker_idx
  ON public.collection_schedules (assigned_worker_id, scheduled_date);

-- 7. Role & Ward isolation helper functions.
CREATE OR REPLACE FUNCTION public.pwm_is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND p.role IN ('super_admin', 'admin')
      AND p.account_status = 'active'
  );
$function$;

CREATE OR REPLACE FUNCTION public.pwm_is_active_ward_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND p.role = 'ward_admin'
      AND p.account_status = 'active'
  );
$function$;

CREATE OR REPLACE FUNCTION public.pwm_is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.pwm_is_super_admin() OR public.pwm_is_active_ward_admin();
$function$;

CREATE OR REPLACE FUNCTION public.pwm_can_manage_ward(target_ward_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.pwm_is_super_admin()
    OR (
      target_ward_id IS NOT NULL
      AND public.pwm_is_active_ward_admin()
      AND EXISTS (
        SELECT 1
        FROM public.ward_admins AS wa
        WHERE wa.ward_id = target_ward_id
          AND wa.profile_id = auth.uid()
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.pwm_can_access_complaint(target_complaint_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.pwm_is_super_admin()
    OR (
      public.pwm_is_active_ward_admin()
      AND EXISTS (
        SELECT 1
        FROM public.complaints AS c
        WHERE c.id = target_complaint_id
          AND public.pwm_can_manage_ward(c.ward_id)
      )
    )
    OR (
      public.pwm_is_active_citizen()
      AND EXISTS (
        SELECT 1
        FROM public.complaints AS c
        WHERE c.id = target_complaint_id
          AND c.citizen_id = auth.uid()
      )
    )
    OR (
      public.pwm_is_active_worker()
      AND EXISTS (
        SELECT 1
        FROM public.collection_tasks AS t
        JOIN public.workers AS w ON w.id = t.worker_id
        WHERE t.complaint_id = target_complaint_id
          AND w.profile_id = auth.uid()
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.pwm_ward_admin_can_view_profile(
  target_profile_id uuid,
  target_role text,
  target_ward_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.pwm_is_active_ward_admin()
    AND target_role IN ('citizen', 'worker')
    AND (
      public.pwm_can_manage_ward(target_ward_id)
      OR EXISTS (
        SELECT 1
        FROM public.workers AS w
        WHERE w.profile_id = target_profile_id
          AND public.pwm_can_manage_ward(w.ward_id)
      )
      OR EXISTS (
        SELECT 1
        FROM public.complaints AS c
        WHERE c.citizen_id = target_profile_id
          AND public.pwm_can_manage_ward(c.ward_id)
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.pwm_ward_admin_can_view_activity(
  target_actor_id uuid,
  target_entity_type text,
  target_entity_id uuid,
  target_metadata jsonb
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.pwm_is_active_ward_admin()
    AND (
      target_actor_id = auth.uid()
      OR (
        (target_metadata ->> 'ward_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public.pwm_can_manage_ward((target_metadata ->> 'ward_id')::uuid)
      )
      OR (target_entity_type = 'ward' AND public.pwm_can_manage_ward(target_entity_id))
      OR (target_entity_type = 'complaint' AND public.pwm_can_access_complaint(target_entity_id))
      OR (target_entity_type = 'collection_task' AND public.pwm_can_access_collection_task(target_entity_id))
      OR (
        target_entity_type = 'worker'
        AND EXISTS (
          SELECT 1
          FROM public.workers AS w
          WHERE w.id = target_entity_id
            AND public.pwm_can_manage_ward(w.ward_id)
        )
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.pwm_is_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_is_active_ward_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_can_manage_ward(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_ward_admin_can_view_profile(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_ward_admin_can_view_activity(uuid, text, uuid, jsonb) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.pwm_is_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_is_active_ward_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_can_manage_ward(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_ward_admin_can_view_profile(uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_ward_admin_can_view_activity(uuid, text, uuid, jsonb) TO authenticated;

-- 8. Privileges and RLS for ward_admins + updated ward-isolated policies on existing tables.
REVOKE ALL ON public.ward_admins FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ward_admins TO authenticated;
GRANT ALL ON public.ward_admins TO service_role;
ALTER TABLE public.ward_admins ENABLE ROW LEVEL SECURITY;

CREATE POLICY ward_admins_read_authorized
ON public.ward_admins FOR SELECT TO authenticated
USING (public.pwm_is_super_admin() OR profile_id = auth.uid());

CREATE POLICY ward_admins_super_manage
ON public.ward_admins FOR ALL TO authenticated
USING (public.pwm_is_super_admin())
WITH CHECK (public.pwm_is_super_admin());

-- Wards policies (Super Admin creates/deletes/manages all; Ward Admin updates only assigned wards).
DROP POLICY IF EXISTS wards_admin_manage ON public.wards;
DROP POLICY IF EXISTS pwm_phase7_wards_insert_guard ON public.wards;
DROP POLICY IF EXISTS pwm_phase7_wards_update_guard ON public.wards;
DROP POLICY IF EXISTS pwm_phase7_wards_delete_guard ON public.wards;

CREATE POLICY wards_super_admin_insert
ON public.wards FOR INSERT TO authenticated
WITH CHECK (public.pwm_is_super_admin());

CREATE POLICY wards_super_admin_delete
ON public.wards FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

CREATE POLICY wards_admin_update_scoped
ON public.wards FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(id))
WITH CHECK (public.pwm_can_manage_ward(id));

CREATE POLICY pwm_phase7_wards_insert_guard
ON public.wards AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.pwm_is_super_admin());

CREATE POLICY pwm_phase7_wards_update_guard
ON public.wards AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(id))
WITH CHECK (public.pwm_can_manage_ward(id));

CREATE POLICY pwm_phase7_wards_delete_guard
ON public.wards AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

-- Waste categories (Super Admin manages categories).
DROP POLICY IF EXISTS waste_categories_admin_manage ON public.waste_categories;
DROP POLICY IF EXISTS pwm_phase7_categories_insert_guard ON public.waste_categories;
DROP POLICY IF EXISTS pwm_phase7_categories_update_guard ON public.waste_categories;
DROP POLICY IF EXISTS pwm_phase7_categories_delete_guard ON public.waste_categories;

CREATE POLICY waste_categories_super_admin_manage
ON public.waste_categories FOR ALL TO authenticated
USING (public.pwm_is_super_admin())
WITH CHECK (public.pwm_is_super_admin());

CREATE POLICY pwm_phase7_categories_insert_guard
ON public.waste_categories AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.pwm_is_super_admin());

CREATE POLICY pwm_phase7_categories_update_guard
ON public.waste_categories AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.pwm_is_super_admin())
WITH CHECK (public.pwm_is_super_admin());

CREATE POLICY pwm_phase7_categories_delete_guard
ON public.waste_categories AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

-- Profiles (Super Admin reads all; Ward Admin reads only citizens/workers in assigned wards).
DROP POLICY IF EXISTS profiles_read_self_or_admin ON public.profiles;
DROP POLICY IF EXISTS pwm_phase7_profiles_read_guard ON public.profiles;

CREATE POLICY profiles_read_scoped
ON public.profiles FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR public.pwm_is_super_admin()
  OR public.pwm_ward_admin_can_view_profile(id, role, ward_id)
);

CREATE POLICY pwm_phase7_profiles_read_guard
ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR public.pwm_is_super_admin()
  OR public.pwm_ward_admin_can_view_profile(id, role, ward_id)
);

-- Complaints (Ward Admin strictly isolated to assigned wards).
DROP POLICY IF EXISTS complaints_read_authorized ON public.complaints;
DROP POLICY IF EXISTS complaints_update_admin ON public.complaints;
DROP POLICY IF EXISTS pwm_phase7_complaints_read_guard ON public.complaints;
DROP POLICY IF EXISTS pwm_phase7_complaints_update_guard ON public.complaints;

CREATE POLICY complaints_read_authorized
ON public.complaints FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
  OR (citizen_id = auth.uid() AND public.pwm_is_active_citizen())
  OR EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    JOIN public.workers AS w ON w.id = t.worker_id
    WHERE t.complaint_id = complaints.id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

CREATE POLICY complaints_update_admin
ON public.complaints FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(ward_id))
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY pwm_phase7_complaints_read_guard
ON public.complaints AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
  OR (citizen_id = auth.uid() AND public.pwm_is_active_citizen())
  OR EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    JOIN public.workers AS w ON w.id = t.worker_id
    WHERE t.complaint_id = complaints.id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

CREATE POLICY pwm_phase7_complaints_update_guard
ON public.complaints AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(ward_id))
WITH CHECK (public.pwm_can_manage_ward(ward_id));

-- Workers (Ward Admin sees and updates only workers assigned to their ward).
DROP POLICY IF EXISTS workers_read_self_or_admin ON public.workers;
DROP POLICY IF EXISTS workers_admin_manage ON public.workers;
DROP POLICY IF EXISTS pwm_phase7_workers_read_guard ON public.workers;
DROP POLICY IF EXISTS pwm_phase7_workers_insert_guard ON public.workers;
DROP POLICY IF EXISTS pwm_phase7_workers_update_guard ON public.workers;
DROP POLICY IF EXISTS pwm_phase7_workers_delete_guard ON public.workers;

CREATE POLICY workers_read_scoped
ON public.workers FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (profile_id = auth.uid() AND public.pwm_is_active_worker())
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
);

CREATE POLICY workers_insert_scoped
ON public.workers FOR INSERT TO authenticated
WITH CHECK (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
);

CREATE POLICY workers_update_scoped
ON public.workers FOR UPDATE TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
)
WITH CHECK (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
);

CREATE POLICY workers_delete_super
ON public.workers FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

CREATE POLICY pwm_phase7_workers_read_guard
ON public.workers AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (profile_id = auth.uid() AND public.pwm_is_active_worker())
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
);

CREATE POLICY pwm_phase7_workers_insert_guard
ON public.workers AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
);

CREATE POLICY pwm_phase7_workers_update_guard
ON public.workers AS RESTRICTIVE FOR UPDATE TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
)
WITH CHECK (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_manage_ward(ward_id))
);

CREATE POLICY pwm_phase7_workers_delete_guard
ON public.workers AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.pwm_is_super_admin());

-- Collection tasks (Ward Admin strictly isolated to tasks for complaints in assigned wards).
DROP POLICY IF EXISTS collection_tasks_read_assigned_or_admin ON public.collection_tasks;
DROP POLICY IF EXISTS collection_tasks_insert_admin ON public.collection_tasks;
DROP POLICY IF EXISTS collection_tasks_update_assigned_or_admin ON public.collection_tasks;
DROP POLICY IF EXISTS pwm_phase7_tasks_read_guard ON public.collection_tasks;
DROP POLICY IF EXISTS pwm_phase7_tasks_insert_guard ON public.collection_tasks;
DROP POLICY IF EXISTS pwm_phase7_tasks_update_guard ON public.collection_tasks;

CREATE POLICY collection_tasks_read_scoped
ON public.collection_tasks FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

CREATE POLICY collection_tasks_insert_scoped
ON public.collection_tasks FOR INSERT TO authenticated
WITH CHECK (
  public.pwm_can_access_complaint(complaint_id)
  AND public.pwm_is_active_admin()
  AND assigned_by = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.workers AS w
    JOIN public.profiles AS p ON p.id = w.profile_id
    WHERE w.id = worker_id
      AND w.availability_status = 'available'
      AND p.role = 'worker'
      AND p.account_status = 'active'
  )
);

CREATE POLICY collection_tasks_update_scoped
ON public.collection_tasks FOR UPDATE TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
)
WITH CHECK (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

CREATE POLICY pwm_phase7_tasks_read_guard
ON public.collection_tasks AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

CREATE POLICY pwm_phase7_tasks_insert_guard
ON public.collection_tasks AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  public.pwm_is_active_admin()
  AND public.pwm_can_access_complaint(complaint_id)
  AND assigned_by = auth.uid()
);

CREATE POLICY pwm_phase7_tasks_update_guard
ON public.collection_tasks AS RESTRICTIVE FOR UPDATE TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
)
WITH CHECK (
  public.pwm_is_super_admin()
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

-- Collection assignment history & collection records (delegate to pwm_can_access_complaint).
DROP POLICY IF EXISTS collection_assignment_history_read_authorized ON public.collection_assignment_history;
CREATE POLICY collection_assignment_history_read_authorized
ON public.collection_assignment_history FOR SELECT TO authenticated
USING (
  public.pwm_can_access_complaint(complaint_id)
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

DROP POLICY IF EXISTS collection_records_read_authorized ON public.collection_records;
DROP POLICY IF EXISTS pwm_phase7_records_read_guard ON public.collection_records;
CREATE POLICY collection_records_read_authorized
ON public.collection_records FOR SELECT TO authenticated
USING (public.pwm_can_access_collection_task(task_id));

CREATE POLICY pwm_phase7_records_read_guard
ON public.collection_records AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.pwm_can_access_collection_task(task_id));

-- Collection schedules (Ward Admin manages only schedules for assigned wards).
DROP POLICY IF EXISTS collection_schedules_admin_manage ON public.collection_schedules;
DROP POLICY IF EXISTS pwm_phase7_schedules_read_authenticated_guard ON public.collection_schedules;
DROP POLICY IF EXISTS pwm_phase7_schedules_insert_guard ON public.collection_schedules;
DROP POLICY IF EXISTS pwm_phase7_schedules_update_guard ON public.collection_schedules;
DROP POLICY IF EXISTS pwm_phase7_schedules_delete_guard ON public.collection_schedules;

CREATE POLICY collection_schedules_admin_manage
ON public.collection_schedules FOR ALL TO authenticated
USING (public.pwm_can_manage_ward(ward_id))
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY pwm_phase7_schedules_read_authenticated_guard
ON public.collection_schedules AS RESTRICTIVE FOR SELECT TO authenticated
USING (schedule_status = 'scheduled' OR public.pwm_can_manage_ward(ward_id));

CREATE POLICY pwm_phase7_schedules_insert_guard
ON public.collection_schedules AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY pwm_phase7_schedules_update_guard
ON public.collection_schedules AS RESTRICTIVE FOR UPDATE TO authenticated
USING (public.pwm_can_manage_ward(ward_id))
WITH CHECK (public.pwm_can_manage_ward(ward_id));

CREATE POLICY pwm_phase7_schedules_delete_guard
ON public.collection_schedules AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.pwm_can_manage_ward(ward_id));

-- Feedback (Ward Admin reads feedback only for complaints in assigned wards).
DROP POLICY IF EXISTS feedback_read_citizen_or_admin ON public.feedback;
DROP POLICY IF EXISTS pwm_phase7_feedback_read_guard ON public.feedback;

CREATE POLICY feedback_read_scoped
ON public.feedback FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (citizen_id = auth.uid() AND public.pwm_is_active_citizen())
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
);

CREATE POLICY pwm_phase7_feedback_read_guard
ON public.feedback AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR (citizen_id = auth.uid() AND public.pwm_is_active_citizen())
  OR (public.pwm_is_active_ward_admin() AND public.pwm_can_access_complaint(complaint_id))
);

-- Activity logs (Super Admin reads all; Ward Admin reads ward-scoped activity).
DROP POLICY IF EXISTS activity_logs_admin_read ON public.activity_logs;
DROP POLICY IF EXISTS pwm_phase7_activity_logs_read_guard ON public.activity_logs;

CREATE POLICY activity_logs_admin_read
ON public.activity_logs FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR public.pwm_ward_admin_can_view_activity(actor_id, entity_type, entity_id, metadata)
);

CREATE POLICY pwm_phase7_activity_logs_read_guard
ON public.activity_logs AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  public.pwm_is_super_admin()
  OR public.pwm_ward_admin_can_view_activity(actor_id, entity_type, entity_id, metadata)
);

-- System settings (Super Admin only).
DROP POLICY IF EXISTS system_settings_admin_read ON public.system_settings;
DROP POLICY IF EXISTS system_settings_admin_write ON public.system_settings;
DROP POLICY IF EXISTS system_settings_admin_update ON public.system_settings;

CREATE POLICY system_settings_super_read
ON public.system_settings FOR SELECT TO authenticated
USING (public.pwm_is_super_admin());

CREATE POLICY system_settings_super_write
ON public.system_settings FOR INSERT TO authenticated
WITH CHECK (public.pwm_is_super_admin());

CREATE POLICY system_settings_super_update
ON public.system_settings FOR UPDATE TO authenticated
USING (public.pwm_is_super_admin())
WITH CHECK (public.pwm_is_super_admin());

-- 9. Upgrade workflow RPCs to enforce ward-level authorization!
CREATE OR REPLACE FUNCTION public.pwm_admin_review_complaint(
  target_complaint_id uuid,
  approve boolean,
  review_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_status text;
  complaint_ward_id uuid;
  rejection_detail text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required for complaint review';
  END IF;

  IF approve IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Choose whether to verify or reject the complaint';
  END IF;

  IF review_reason IS NOT NULL AND char_length(btrim(review_reason)) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'The review note must be 1000 characters or fewer';
  END IF;

  IF NOT approve THEN
    rejection_detail := NULLIF(btrim(review_reason), '');
    IF rejection_detail IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023',
        MESSAGE = 'A rejection reason is required';
    END IF;
  END IF;

  SELECT status, ward_id
  INTO current_status, complaint_ward_id
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to manage complaints in this ward';
  END IF;

  IF current_status NOT IN ('submitted', 'verified') THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only submitted or verified complaints can be reviewed';
  END IF;

  IF approve AND current_status = 'submitted' THEN
    PERFORM pg_catalog.set_config(
      'pwm.workflow_reason',
      COALESCE(NULLIF(btrim(review_reason), ''), 'Verified by an administrator.'),
      true
    );
    UPDATE public.complaints
    SET status = 'verified', rejection_reason = NULL
    WHERE id = target_complaint_id;
    PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);
    INSERT INTO public.activity_logs (
      actor_id, action, entity_type, entity_id, metadata
    )
    VALUES (
      auth.uid(), 'complaint_verified', 'complaint', target_complaint_id,
      pg_catalog.jsonb_build_object(
        'ward_id', complaint_ward_id,
        'review_reason', NULLIF(btrim(review_reason), '')
      )
    );
  ELSIF NOT approve THEN
    PERFORM pg_catalog.set_config('pwm.workflow_reason', rejection_detail, true);
    UPDATE public.complaints
    SET status = 'rejected', rejection_reason = rejection_detail
    WHERE id = target_complaint_id;
    PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);
    INSERT INTO public.activity_logs (
      actor_id, action, entity_type, entity_id, metadata
    )
    VALUES (
      auth.uid(), 'complaint_rejected', 'complaint', target_complaint_id,
      pg_catalog.jsonb_build_object(
        'ward_id', complaint_ward_id,
        'rejection_reason', rejection_detail
      )
    );
  ELSE
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'This complaint has already been verified';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_assign_complaint(
  target_complaint_id uuid,
  target_worker_id uuid,
  assignment_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  complaint_status text;
  complaint_ward_id uuid;
  worker_profile_id uuid;
  worker_ward_id uuid;
  worker_availability text;
  created_task_id uuid;
  reason text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to assign a worker';
  END IF;

  IF target_worker_id IS NULL
    OR (assignment_reason IS NOT NULL
      AND char_length(btrim(assignment_reason)) > 1000) THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Invalid worker assignment values';
  END IF;

  SELECT status, ward_id
  INTO complaint_status, complaint_ward_id
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to assign complaints in this ward';
  END IF;

  IF complaint_status <> 'verified' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only verified complaints can be assigned';
  END IF;

  SELECT w.profile_id, w.availability_status, w.ward_id
  INTO worker_profile_id, worker_availability, worker_ward_id
  FROM public.workers AS w
  JOIN public.profiles AS p ON p.id = w.profile_id
  WHERE w.id = target_worker_id
    AND p.role = 'worker'
    AND p.account_status = 'active'
  FOR UPDATE OF w;

  IF NOT FOUND OR worker_availability <> 'available' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Choose an active, available worker';
  END IF;

  IF NOT public.pwm_is_super_admin() AND (worker_ward_id IS DISTINCT FROM complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Ward administrators can only assign workers belonging to the complaint ward';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    WHERE t.worker_id = target_worker_id
      AND t.task_status IN ('assigned', 'in_progress')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'This worker already has an active collection task';
  END IF;

  reason := NULLIF(btrim(assignment_reason), '');
  PERFORM pg_catalog.set_config(
    'pwm.workflow_reason',
    COALESCE(reason, 'Assigned by an administrator.'),
    true
  );

  UPDATE public.workers
  SET availability_status = 'unavailable'
  WHERE id = target_worker_id;

  INSERT INTO public.collection_tasks (complaint_id, worker_id, assigned_by)
  VALUES (target_complaint_id, target_worker_id, auth.uid())
  RETURNING id INTO created_task_id;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);

  INSERT INTO public.notifications (user_id, title, message, notification_type)
  SELECT
    worker_profile_id,
    'New collection task',
    'Complaint ' || c.complaint_number || ' is assigned to you.',
    'task_assignment'
  FROM public.complaints AS c
  WHERE c.id = target_complaint_id;

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(), 'collection_task_assigned', 'collection_task', created_task_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'complaint_id', target_complaint_id,
      'worker_id', target_worker_id,
      'assignment_reason', reason
    )
  );

  RETURN created_task_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_cancel_assignment(
  target_task_id uuid,
  cancellation_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  target_complaint_id uuid;
  complaint_ward_id uuid;
  target_worker_id uuid;
  current_status text;
  reason text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to cancel an assignment';
  END IF;

  reason := NULLIF(btrim(cancellation_reason), '');
  IF reason IS NULL OR char_length(reason) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'A cancellation reason of 1 to 1000 characters is required';
  END IF;

  SELECT complaint_id
  INTO target_complaint_id
  FROM public.collection_tasks
  WHERE id = target_task_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Collection task not found';
  END IF;

  SELECT ward_id
  INTO complaint_ward_id
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT public.pwm_can_manage_ward(complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to cancel tasks in this ward';
  END IF;

  SELECT worker_id, task_status
  INTO target_worker_id, current_status
  FROM public.collection_tasks
  WHERE id = target_task_id
  FOR UPDATE;

  IF current_status IS NULL OR current_status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only an active assignment can be cancelled';
  END IF;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', reason, true);
  UPDATE public.collection_tasks
  SET task_status = 'cancelled'
  WHERE id = target_task_id;
  PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);

  UPDATE public.workers
  SET availability_status = CASE
    WHEN EXISTS (
      SELECT 1
      FROM public.collection_tasks AS t
      WHERE t.worker_id = target_worker_id
        AND t.task_status IN ('assigned', 'in_progress')
    ) THEN 'unavailable'
    ELSE 'available'
  END
  WHERE id = target_worker_id
    AND availability_status <> 'on_leave';

  INSERT INTO public.notifications (user_id, title, message, notification_type)
  SELECT
    w.profile_id,
    'Collection assignment cancelled',
    'An administrator cancelled your assignment. Reason: ' || reason,
    'task_assignment'
  FROM public.workers AS w
  WHERE w.id = target_worker_id;

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(), 'collection_task_cancelled', 'collection_task', target_task_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'complaint_id', target_complaint_id,
      'worker_id', target_worker_id,
      'reason', reason
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_set_complaint_priority(
  target_complaint_id uuid,
  target_priority text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  previous_priority text;
  complaint_ward_id uuid;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to change complaint priority';
  END IF;

  IF target_priority IS NULL
    OR target_priority NOT IN ('low', 'normal', 'high', 'urgent') THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Choose a valid complaint priority';
  END IF;

  SELECT priority, ward_id
  INTO previous_priority, complaint_ward_id
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to manage complaints in this ward';
  END IF;

  IF previous_priority = target_priority THEN
    RETURN;
  END IF;

  UPDATE public.complaints
  SET priority = target_priority
  WHERE id = target_complaint_id;

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(), 'complaint_priority_changed', 'complaint', target_complaint_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'previous_priority', previous_priority,
      'new_priority', target_priority
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_resolve_complaint(
  target_complaint_id uuid,
  resolution_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_status text;
  complaint_ward_id uuid;
  completed_task_id uuid;
  completed_worker_id uuid;
  completed_worker_profile_id uuid;
  after_path text;
  reason text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to verify completion';
  END IF;

  reason := NULLIF(btrim(resolution_reason), '');
  IF reason IS NULL OR char_length(reason) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'A resolution note of 1 to 1000 characters is required';
  END IF;

  SELECT status, ward_id
  INTO current_status, complaint_ward_id
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to resolve complaints in this ward';
  END IF;

  IF current_status <> 'in_progress' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only an in-progress complaint can be resolved';
  END IF;

  SELECT t.id, t.worker_id, w.profile_id, r.after_image_path
  INTO completed_task_id, completed_worker_id, completed_worker_profile_id, after_path
  FROM public.collection_tasks AS t
  JOIN public.collection_records AS r ON r.task_id = t.id
  JOIN public.workers AS w ON w.id = t.worker_id
  WHERE t.complaint_id = target_complaint_id
    AND t.task_status = 'completed'
  ORDER BY t.completed_at DESC
  LIMIT 1
  FOR UPDATE OF t;

  IF NOT FOUND OR after_path IS NULL
    OR after_path !~ (
      '^workers/' || completed_worker_profile_id::text || '/'
      || completed_task_id::text || '/[A-Za-z0-9][A-Za-z0-9._-]{0,255}$'
    )
    OR NOT EXISTS (
    SELECT 1
    FROM storage.objects AS o
    WHERE o.bucket_id = 'pwm-complaint-evidence'
      AND o.name = after_path
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'A completed task with stored after-collection evidence is required';
  END IF;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', reason, true);
  UPDATE public.complaints
  SET status = 'resolved'
  WHERE id = target_complaint_id;
  PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);

  UPDATE public.workers
  SET availability_status = CASE
    WHEN EXISTS (
      SELECT 1
      FROM public.collection_tasks AS t
      WHERE t.worker_id = completed_worker_id
        AND t.task_status IN ('assigned', 'in_progress')
    ) THEN 'unavailable'
    ELSE 'available'
  END
  WHERE id = completed_worker_id
    AND availability_status <> 'on_leave';

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(), 'complaint_resolved', 'complaint', target_complaint_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'task_id', completed_task_id,
      'worker_id', completed_worker_id,
      'resolution_reason', reason
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_set_profile_access(
  target_profile_id uuid,
  target_role text,
  target_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  previous_role text;
  previous_status text;
  previous_ward_id uuid;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required for this operation';
  END IF;

  IF target_profile_id IS NULL
    OR target_role IS NULL
    OR target_role NOT IN ('citizen', 'worker')
    OR target_status IS NULL
    OR target_status NOT IN ('active', 'suspended', 'disabled') THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Invalid profile access values';
  END IF;

  SELECT p.role, p.account_status, p.ward_id
  INTO previous_role, previous_status, previous_ward_id
  FROM public.profiles AS p
  WHERE p.id = target_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Profile not found';
  END IF;

  IF previous_role IN ('admin', 'super_admin', 'ward_admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Administrator roles must be managed by a Super Admin';
  END IF;

  IF NOT public.pwm_is_super_admin()
    AND NOT public.pwm_ward_admin_can_view_profile(target_profile_id, previous_role, previous_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You can only manage citizens and workers within your assigned wards';
  END IF;

  IF previous_role = target_role AND previous_status = target_status THEN
    RETURN;
  END IF;

  UPDATE public.profiles
  SET role = target_role,
      account_status = target_status
  WHERE id = target_profile_id;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'profile_access_updated',
    'profile',
    target_profile_id,
    pg_catalog.jsonb_build_object(
      'ward_id', previous_ward_id,
      'previous_role', previous_role,
      'new_role', target_role,
      'previous_status', previous_status,
      'new_status', target_status
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_update_profile_details(
  target_profile_id uuid,
  target_full_name text,
  target_phone text,
  target_address text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  target_role text;
  target_ward_id uuid;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required';
  END IF;

  SELECT role, ward_id
  INTO target_role, target_ward_id
  FROM public.profiles
  WHERE id = target_profile_id;

  IF NOT FOUND OR target_role IN ('admin', 'super_admin', 'ward_admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Only citizen and worker profiles may be edited';
  END IF;

  IF NOT public.pwm_is_super_admin()
    AND NOT public.pwm_ward_admin_can_view_profile(target_profile_id, target_role, target_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You can only edit profiles within your assigned wards';
  END IF;

  UPDATE public.profiles
  SET full_name = NULLIF(pg_catalog.btrim(target_full_name), ''),
      phone = NULLIF(pg_catalog.btrim(target_phone), ''),
      address = NULLIF(pg_catalog.btrim(target_address), '')
  WHERE id = target_profile_id;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'profile_details_updated',
    'profile',
    target_profile_id,
    pg_catalog.jsonb_build_object('ward_id', target_ward_id)
  );
END;
$function$;

-- Replace pwm_admin_provision_worker with optional target_ward_id parameter.
DROP FUNCTION IF EXISTS public.pwm_admin_provision_worker(uuid, text);

CREATE FUNCTION public.pwm_admin_provision_worker(
  target_profile_id uuid,
  target_employee_number text,
  target_ward_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  profile_role text;
  profile_status text;
  profile_ward_id uuid;
  effective_ward_id uuid;
  created_worker_id uuid;
  employee_number_value text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to provision a worker';
  END IF;

  employee_number_value := NULLIF(btrim(target_employee_number), '');
  IF employee_number_value IS NULL
    OR char_length(employee_number_value) > 64 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Employee number must contain 1 to 64 characters';
  END IF;

  SELECT role, account_status, ward_id
  INTO profile_role, profile_status, profile_ward_id
  FROM public.profiles
  WHERE id = target_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Worker profile not found';
  END IF;

  IF profile_role NOT IN ('citizen', 'worker')
    OR profile_status <> 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only active citizen or worker profiles can be provisioned';
  END IF;

  effective_ward_id := COALESCE(target_ward_id, profile_ward_id);

  IF target_ward_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.wards WHERE id = target_ward_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Assigned ward not found';
  END IF;

  IF NOT public.pwm_is_super_admin() THEN
    IF effective_ward_id IS NULL OR NOT public.pwm_can_manage_ward(effective_ward_id) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Ward administrators must provision workers into their own assigned ward';
    END IF;
    IF profile_ward_id IS NOT NULL AND NOT public.pwm_can_manage_ward(profile_ward_id) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'You cannot provision a profile assigned to another ward';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.workers WHERE profile_id = target_profile_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505',
      MESSAGE = 'This profile already has a worker record';
  END IF;

  IF effective_ward_id IS NOT NULL AND effective_ward_id IS DISTINCT FROM profile_ward_id THEN
    UPDATE public.profiles
    SET ward_id = effective_ward_id
    WHERE id = target_profile_id;
  END IF;

  PERFORM public.pwm_admin_set_profile_access(
    target_profile_id,
    'worker',
    'active'
  );

  INSERT INTO public.workers (profile_id, employee_number, ward_id)
  VALUES (target_profile_id, employee_number_value, effective_ward_id)
  RETURNING id INTO created_worker_id;

  INSERT INTO public.activity_logs (
    actor_id, action, entity_type, entity_id, metadata
  )
  VALUES (
    auth.uid(), 'worker_provisioned', 'worker', created_worker_id,
    pg_catalog.jsonb_build_object(
      'profile_id', target_profile_id,
      'employee_number', employee_number_value,
      'ward_id', effective_ward_id
    )
  );

  INSERT INTO public.notifications (user_id, title, message, notification_type)
  VALUES (
    target_profile_id,
    'Worker access enabled',
    'Your account has been authorized for the field worker portal.',
    'task_assignment'
  );

  RETURN created_worker_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_admin_provision_worker(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_provision_worker(uuid, text, uuid)
  TO authenticated;

-- 10. New RPCs for Super Admin ward-admin management, worker ward assignment, complaint ward verification, citizen ward selection.
CREATE OR REPLACE FUNCTION public.pwm_super_admin_set_role(
  target_profile_id uuid,
  target_role text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  previous_role text;
BEGIN
  IF NOT public.pwm_is_super_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Only a Super Admin can change administrative roles';
  END IF;

  IF target_profile_id IS NULL
    OR target_role NOT IN ('citizen', 'ward_admin', 'super_admin') THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Choose citizen, ward_admin, or super_admin role';
  END IF;

  IF target_profile_id = auth.uid() AND target_role <> 'super_admin' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'You cannot demote your own Super Admin session';
  END IF;

  SELECT role INTO previous_role
  FROM public.profiles
  WHERE id = target_profile_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Profile not found';
  END IF;

  IF previous_role = 'worker' AND target_role <> 'worker' THEN
    IF EXISTS (
      SELECT 1
      FROM public.collection_tasks AS t
      JOIN public.workers AS w ON w.id = t.worker_id
      WHERE w.profile_id = target_profile_id
        AND t.task_status IN ('assigned', 'in_progress')
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '55000',
        MESSAGE = 'Complete or cancel this worker’s active tasks before changing role';
    END IF;
  END IF;

  UPDATE public.profiles
  SET role = target_role
  WHERE id = target_profile_id;

  IF target_role <> 'ward_admin' THEN
    DELETE FROM public.ward_admins WHERE profile_id = target_profile_id;
  END IF;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'super_admin_role_updated',
    'profile',
    target_profile_id,
    pg_catalog.jsonb_build_object(
      'previous_role', previous_role,
      'new_role', target_role
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_super_admin_assign_ward_admin(
  target_profile_id uuid,
  target_ward_id uuid,
  assign boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  profile_role text;
  profile_status text;
BEGIN
  IF NOT public.pwm_is_super_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Only a Super Admin can assign ward administrators';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wards WHERE id = target_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Ward not found';
  END IF;

  SELECT role, account_status
  INTO profile_role, profile_status
  FROM public.profiles
  WHERE id = target_profile_id
  FOR UPDATE;

  IF NOT FOUND OR profile_status <> 'active' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002',
      MESSAGE = 'An active user profile is required';
  END IF;

  IF assign THEN
    IF profile_role = 'worker' THEN
      RAISE EXCEPTION USING ERRCODE = '55000',
        MESSAGE = 'Change the worker role before assigning as a Ward Admin';
    END IF;

    IF profile_role = 'citizen' THEN
      UPDATE public.profiles SET role = 'ward_admin' WHERE id = target_profile_id;
    END IF;

    INSERT INTO public.ward_admins (ward_id, profile_id, assigned_by)
    VALUES (target_ward_id, target_profile_id, auth.uid())
    ON CONFLICT (ward_id, profile_id) DO NOTHING;

    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT
      target_profile_id,
      'Ward administrator assignment',
      'You have been assigned to manage Ward ' || w.ward_number || ' · ' || w.ward_name || '.',
      'system'
    FROM public.wards AS w
    WHERE w.id = target_ward_id;

    INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      auth.uid(),
      'ward_admin_assigned',
      'ward_admin',
      target_profile_id,
      pg_catalog.jsonb_build_object('ward_id', target_ward_id)
    );
  ELSE
    DELETE FROM public.ward_admins
    WHERE ward_id = target_ward_id
      AND profile_id = target_profile_id;

    INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      auth.uid(),
      'ward_admin_unassigned',
      'ward_admin',
      target_profile_id,
      pg_catalog.jsonb_build_object('ward_id', target_ward_id)
    );
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_assign_worker_ward(
  target_worker_id uuid,
  target_ward_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  worker_profile_id uuid;
  current_ward_id uuid;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required';
  END IF;

  IF target_ward_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.wards WHERE id = target_ward_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Ward not found';
  END IF;

  SELECT profile_id, ward_id
  INTO worker_profile_id, current_ward_id
  FROM public.workers
  WHERE id = target_worker_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Worker not found';
  END IF;

  IF NOT public.pwm_is_super_admin() THEN
    IF NOT public.pwm_can_manage_ward(target_ward_id)
      OR (current_ward_id IS NOT NULL AND NOT public.pwm_can_manage_ward(current_ward_id)) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Ward administrators can only assign workers within their assigned wards';
    END IF;
  END IF;

  UPDATE public.workers SET ward_id = target_ward_id WHERE id = target_worker_id;
  UPDATE public.profiles SET ward_id = target_ward_id WHERE id = worker_profile_id;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'worker_ward_updated',
    'worker',
    target_worker_id,
    pg_catalog.jsonb_build_object('ward_id', target_ward_id, 'previous_ward_id', current_ward_id)
  );
END;
$function$;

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
  SET ward_id = target_ward_id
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

CREATE OR REPLACE FUNCTION public.pwm_citizen_set_ward(target_ward_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.pwm_is_active_citizen() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active citizen account is required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.wards WHERE id = target_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Selected ward does not exist';
  END IF;

  UPDATE public.profiles
  SET ward_id = target_ward_id
  WHERE id = auth.uid();
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_super_admin_set_role(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pwm_super_admin_assign_ward_admin(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pwm_admin_assign_worker_ward(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pwm_admin_update_complaint_ward(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pwm_citizen_set_ward(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pwm_super_admin_set_role(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_super_admin_assign_ward_admin(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_assign_worker_ward(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_update_complaint_ward(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_citizen_set_ward(uuid) TO authenticated;

-- 11. Update notification triggers so Ward Admins receive notifications ONLY for their assigned wards.
CREATE OR REPLACE FUNCTION public.pwm_notify_admins_on_complaint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.notifications (user_id, title, message, notification_type)
  SELECT DISTINCT p.id, 'New complaint received',
    'Complaint ' || NEW.complaint_number || ' is ready for review.',
    'complaint_update'
  FROM public.profiles AS p
  LEFT JOIN public.ward_admins AS wa ON wa.profile_id = p.id
  WHERE p.account_status = 'active'
    AND (
      p.role IN ('super_admin', 'admin')
      OR (p.role = 'ward_admin' AND wa.ward_id = NEW.ward_id)
    );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_notify_admins_on_task_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  complaint_ward uuid;
BEGIN
  IF NEW.task_status = 'completed' AND OLD.task_status IS DISTINCT FROM NEW.task_status THEN
    SELECT c.ward_id INTO complaint_ward
    FROM public.complaints AS c
    WHERE c.id = NEW.complaint_id;

    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT DISTINCT p.id, 'Collection completion submitted',
      'A worker submitted collection evidence for administrator review.',
      'complaint_update'
    FROM public.profiles AS p
    LEFT JOIN public.ward_admins AS wa ON wa.profile_id = p.id
    WHERE p.account_status = 'active'
      AND (
        p.role IN ('super_admin', 'admin')
        OR (p.role = 'ward_admin' AND wa.ward_id = complaint_ward)
      );
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;

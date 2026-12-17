BEGIN;

-- Phase 6: Worker Management, Worker Account Status, and Local Schedule Assignment Enhancements

-- 1. Helpful indexes for worker & schedule queries.
CREATE INDEX IF NOT EXISTS collection_schedules_ward_worker_idx
  ON public.collection_schedules (ward_id, assigned_worker_id, scheduled_date);

CREATE INDEX IF NOT EXISTS workers_profile_ward_idx
  ON public.workers (profile_id, ward_id);

-- 2. Extend collection_schedules read RLS so assigned active workers can read their own schedule history too.
DROP POLICY IF EXISTS collection_schedules_worker_read ON public.collection_schedules;
CREATE POLICY collection_schedules_worker_read
ON public.collection_schedules FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = assigned_worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

DROP POLICY IF EXISTS pwm_phase7_schedules_read_authenticated_guard ON public.collection_schedules;
CREATE POLICY pwm_phase7_schedules_read_authenticated_guard
ON public.collection_schedules AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  schedule_status = 'scheduled'
  OR public.pwm_can_manage_ward(ward_id)
  OR EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE w.id = assigned_worker_id
      AND w.profile_id = auth.uid()
      AND public.pwm_is_active_worker()
  )
);

-- 3. Admin RPC: edit worker details (profile contact fields + employee number + availability status) atomically.
CREATE OR REPLACE FUNCTION public.pwm_admin_update_worker(
  target_worker_id uuid,
  target_full_name text,
  target_phone text,
  target_address text,
  target_employee_number text,
  target_availability text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  worker_profile_id uuid;
  worker_ward_id uuid;
  worker_role text;
  emp_value text;
  full_name_value text;
  phone_value text;
  address_value text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to update worker details';
  END IF;

  IF target_worker_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Worker identifier is required';
  END IF;

  emp_value := NULLIF(pg_catalog.btrim(target_employee_number), '');
  IF emp_value IS NULL OR pg_catalog.char_length(emp_value) > 64 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Employee number must contain 1 to 64 characters';
  END IF;

  IF target_availability IS NULL
    OR target_availability NOT IN ('available', 'unavailable', 'on_leave') THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Availability must be available, unavailable, or on_leave';
  END IF;

  full_name_value := NULLIF(pg_catalog.btrim(target_full_name), '');
  IF full_name_value IS NULL OR pg_catalog.char_length(full_name_value) > 160 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Worker full name must contain 1 to 160 characters';
  END IF;

  phone_value := NULLIF(pg_catalog.btrim(target_phone), '');
  address_value := NULLIF(pg_catalog.btrim(target_address), '');

  SELECT w.profile_id, w.ward_id, p.role
  INTO worker_profile_id, worker_ward_id, worker_role
  FROM public.workers AS w
  JOIN public.profiles AS p ON p.id = w.profile_id
  WHERE w.id = target_worker_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Worker record not found';
  END IF;

  IF worker_role <> 'worker' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Associated profile is not a worker account';
  END IF;

  IF NOT public.pwm_is_super_admin() THEN
    IF worker_ward_id IS NULL OR NOT public.pwm_can_manage_ward(worker_ward_id) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Ward administrators can only edit workers assigned to their ward';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.workers AS w
    WHERE pg_catalog.lower(pg_catalog.btrim(w.employee_number)) = pg_catalog.lower(emp_value)
      AND w.id <> target_worker_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505',
      MESSAGE = 'Another worker already uses that employee number';
  END IF;

  UPDATE public.profiles
  SET full_name = full_name_value,
      phone = phone_value,
      address = address_value
  WHERE id = worker_profile_id;

  UPDATE public.workers
  SET employee_number = emp_value,
      availability_status = target_availability
  WHERE id = target_worker_id;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'worker_updated',
    'worker',
    target_worker_id,
    pg_catalog.jsonb_build_object(
      'ward_id', worker_ward_id,
      'employee_number', emp_value,
      'availability_status', target_availability
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_admin_update_worker(uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_update_worker(uuid, text, text, text, text, text)
  TO authenticated;

-- 4. Super Admin RPC: deactivate/suspend or reactivate worker accounts cleanly.
CREATE OR REPLACE FUNCTION public.pwm_super_admin_set_worker_status(
  target_worker_id uuid,
  target_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  worker_profile_id uuid;
  worker_ward_id uuid;
  worker_role text;
  previous_status text;
BEGIN
  IF NOT public.pwm_is_super_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Only a Super Admin can activate or deactivate worker accounts';
  END IF;

  IF target_worker_id IS NULL
    OR target_status IS NULL
    OR target_status NOT IN ('active', 'suspended', 'disabled') THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Invalid worker account status';
  END IF;

  SELECT w.profile_id, w.ward_id, p.role, p.account_status
  INTO worker_profile_id, worker_ward_id, worker_role, previous_status
  FROM public.workers AS w
  JOIN public.profiles AS p ON p.id = w.profile_id
  WHERE w.id = target_worker_id
  FOR UPDATE;

  IF NOT FOUND OR worker_role <> 'worker' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Worker account not found';
  END IF;

  UPDATE public.profiles
  SET account_status = target_status
  WHERE id = worker_profile_id;

  IF target_status IN ('suspended', 'disabled') THEN
    UPDATE public.workers
    SET availability_status = 'unavailable'
    WHERE id = target_worker_id;

    UPDATE public.worker_locations
    SET is_sharing_enabled = false
    WHERE worker_id = target_worker_id;
  ELSIF previous_status <> 'active' THEN
    UPDATE public.workers
    SET availability_status = 'available'
    WHERE id = target_worker_id
      AND availability_status = 'unavailable';

    INSERT INTO public.notifications (user_id, title, message, notification_type)
    VALUES (
      worker_profile_id,
      'Worker account reactivated',
      'Your municipal field worker account has been reactivated by an administrator.',
      'system'
    );
  END IF;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'worker_account_status_updated',
    'worker',
    target_worker_id,
    pg_catalog.jsonb_build_object(
      'ward_id', worker_ward_id,
      'previous_status', previous_status,
      'new_status', target_status
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_super_admin_set_worker_status(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_super_admin_set_worker_status(uuid, text)
  TO authenticated;

-- 5. Admin RPC: create or update collection schedule with local worker assignment and status transition.
CREATE OR REPLACE FUNCTION public.pwm_admin_upsert_schedule(
  target_schedule_id uuid DEFAULT NULL,
  target_ward_id uuid DEFAULT NULL,
  target_category_id uuid DEFAULT NULL,
  target_date date DEFAULT NULL,
  target_time time DEFAULT NULL,
  target_status text DEFAULT 'scheduled',
  target_worker_id uuid DEFAULT NULL,
  clear_worker boolean DEFAULT false,
  target_vehicle_number text DEFAULT NULL,
  target_route_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  existing_schedule public.collection_schedules%ROWTYPE;
  effective_ward_id uuid;
  effective_worker_id uuid;
  worker_ward_id uuid;
  worker_profile_id uuid;
  worker_account_status text;
  saved_schedule_id uuid;
  clean_vehicle text;
  clean_notes text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to manage schedules';
  END IF;

  IF target_status IS NULL OR target_status NOT IN ('scheduled', 'completed', 'cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Schedule status must be scheduled, completed, or cancelled';
  END IF;

  clean_vehicle := NULLIF(pg_catalog.btrim(target_vehicle_number), '');
  clean_notes := NULLIF(pg_catalog.btrim(target_route_notes), '');

  IF target_schedule_id IS NOT NULL THEN
    SELECT *
    INTO existing_schedule
    FROM public.collection_schedules
    WHERE id = target_schedule_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Schedule not found';
    END IF;

    IF NOT public.pwm_can_manage_ward(existing_schedule.ward_id) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'You can only update collection schedules within your assigned ward';
    END IF;

    effective_ward_id := COALESCE(target_ward_id, existing_schedule.ward_id);
    IF NOT public.pwm_can_manage_ward(effective_ward_id) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Target ward is outside your administrative permissions';
    END IF;

    effective_worker_id := CASE
      WHEN clear_worker THEN NULL
      WHEN target_worker_id IS NOT NULL THEN target_worker_id
      ELSE existing_schedule.assigned_worker_id
    END;
  ELSE
    IF target_ward_id IS NULL OR target_category_id IS NULL
      OR target_date IS NULL OR target_time IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023',
        MESSAGE = 'Ward, waste category, date, and time are required';
    END IF;

    IF NOT public.pwm_can_manage_ward(target_ward_id) THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'You can only create collection schedules within your assigned ward';
    END IF;

    effective_ward_id := target_ward_id;
    effective_worker_id := CASE WHEN clear_worker THEN NULL ELSE target_worker_id END;
  END IF;

  IF effective_worker_id IS NOT NULL THEN
    SELECT w.ward_id, w.profile_id, p.account_status
    INTO worker_ward_id, worker_profile_id, worker_account_status
    FROM public.workers AS w
    JOIN public.profiles AS p ON p.id = w.profile_id
    WHERE w.id = effective_worker_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Assigned worker not found';
    END IF;

    IF worker_account_status <> 'active' THEN
      RAISE EXCEPTION USING ERRCODE = '55000',
        MESSAGE = 'Only active workers can be assigned to a collection schedule';
    END IF;

    IF worker_ward_id IS DISTINCT FROM effective_ward_id
      AND NOT public.pwm_is_super_admin() THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Ward administrators can only assign local workers from the same ward';
    END IF;
  END IF;

  IF target_schedule_id IS NOT NULL THEN
    UPDATE public.collection_schedules
    SET ward_id = effective_ward_id,
        category_id = COALESCE(target_category_id, existing_schedule.category_id),
        scheduled_date = COALESCE(target_date, existing_schedule.scheduled_date),
        scheduled_time = COALESCE(target_time, existing_schedule.scheduled_time),
        schedule_status = target_status,
        assigned_worker_id = effective_worker_id,
        vehicle_number = COALESCE(clean_vehicle, existing_schedule.vehicle_number),
        route_notes = COALESCE(clean_notes, existing_schedule.route_notes)
    WHERE id = target_schedule_id
    RETURNING id INTO saved_schedule_id;
  ELSE
    INSERT INTO public.collection_schedules (
      ward_id,
      category_id,
      scheduled_date,
      scheduled_time,
      schedule_status,
      assigned_worker_id,
      vehicle_number,
      route_notes
    )
    VALUES (
      effective_ward_id,
      target_category_id,
      target_date,
      target_time,
      target_status,
      effective_worker_id,
      clean_vehicle,
      clean_notes
    )
    RETURNING id INTO saved_schedule_id;
  END IF;

  IF effective_worker_id IS NOT NULL
    AND (target_schedule_id IS NULL OR existing_schedule.assigned_worker_id IS DISTINCT FROM effective_worker_id) THEN
    INSERT INTO public.notifications (user_id, title, message, notification_type)
    VALUES (
      worker_profile_id,
      'Collection route scheduled',
      'You have been assigned to a ward waste collection schedule.',
      'schedule_update'
    );
  END IF;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    CASE WHEN target_schedule_id IS NULL THEN 'collection_schedule_created' ELSE 'collection_schedule_updated' END,
    'collection_schedule',
    saved_schedule_id,
    pg_catalog.jsonb_build_object(
      'ward_id', effective_ward_id,
      'schedule_status', target_status,
      'assigned_worker_id', effective_worker_id
    )
  );

  RETURN saved_schedule_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_admin_upsert_schedule(
  uuid, uuid, uuid, date, time, text, uuid, boolean, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_upsert_schedule(
  uuid, uuid, uuid, date, time, text, uuid, boolean, text, text
) TO authenticated;

COMMIT;

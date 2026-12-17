BEGIN;

-- Phase 15 schedule metadata. Coordinates are the mapped collection-area anchor,
-- not a claim that the route is optimal.
ALTER TABLE public.collection_schedules
  ADD COLUMN IF NOT EXISTS collection_area text,
  ADD COLUMN IF NOT EXISTS task_deadline timestamptz,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

ALTER TABLE public.collection_schedules
  DROP CONSTRAINT IF EXISTS collection_schedules_coordinates_pair,
  ADD CONSTRAINT collection_schedules_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  );

CREATE INDEX IF NOT EXISTS collection_schedules_worker_slot_idx
  ON public.collection_schedules (assigned_worker_id, scheduled_date, scheduled_time)
  WHERE schedule_status = 'scheduled';

CREATE OR REPLACE FUNCTION public.pwm_prevent_worker_schedule_conflict()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.assigned_worker_id IS NOT NULL AND NEW.schedule_status = 'scheduled'
    AND EXISTS (
      SELECT 1
      FROM public.collection_schedules AS other
      WHERE other.assigned_worker_id = NEW.assigned_worker_id
        AND other.scheduled_date = NEW.scheduled_date
        AND other.scheduled_time = NEW.scheduled_time
        AND other.schedule_status = 'scheduled'
        AND other.id <> NEW.id
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '23P01',
      MESSAGE = 'The selected worker already has a scheduled collection at this date and time';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_collection_schedule_worker_conflict ON public.collection_schedules;
CREATE TRIGGER pwm_collection_schedule_worker_conflict
BEFORE INSERT OR UPDATE OF assigned_worker_id, scheduled_date, scheduled_time, schedule_status
ON public.collection_schedules
FOR EACH ROW EXECUTE FUNCTION public.pwm_prevent_worker_schedule_conflict();

-- Extended RPC used by the schedule editor. It delegates ward/worker authorization,
-- notifications, audit logging, and the existing uniqueness rule to the established RPC.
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
  target_route_notes text DEFAULT NULL,
  target_collection_area text DEFAULT NULL,
  target_deadline timestamptz DEFAULT NULL,
  target_latitude double precision DEFAULT NULL,
  target_longitude double precision DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE saved_id uuid;
BEGIN
  IF (target_latitude IS NULL) <> (target_longitude IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Both map coordinates are required together';
  END IF;
  saved_id := public.pwm_admin_upsert_schedule(
    target_schedule_id, target_ward_id, target_category_id, target_date, target_time,
    target_status, target_worker_id, clear_worker, target_vehicle_number, target_route_notes
  );
  UPDATE public.collection_schedules
  SET collection_area = COALESCE(NULLIF(pg_catalog.btrim(target_collection_area), ''), collection_area),
      task_deadline = COALESCE(target_deadline, task_deadline),
      latitude = COALESCE(target_latitude, latitude),
      longitude = COALESCE(target_longitude, longitude)
  WHERE id = saved_id;
  IF target_status = 'scheduled' THEN
    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT p.id,
      'Collection schedule updated',
      'A collection schedule was published for your ward on ' ||
        (SELECT scheduled_date::text FROM public.collection_schedules WHERE id = saved_id) || '.',
      'schedule_update'
    FROM public.profiles AS p
    WHERE p.role = 'citizen'
      AND p.account_status = 'active'
      AND p.ward_id = (SELECT ward_id FROM public.collection_schedules WHERE id = saved_id);
  END IF;
  RETURN saved_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_admin_upsert_schedule(
  uuid, uuid, uuid, date, time, text, uuid, boolean, text, text,
  text, timestamptz, double precision, double precision
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_upsert_schedule(
  uuid, uuid, uuid, date, time, text, uuid, boolean, text, text,
  text, timestamptz, double precision, double precision
) TO authenticated;

COMMIT;

BEGIN;

-- Phase 10: Complete Complaint Lifecycle (8 Statuses, Deadlines, Direct Reassignment, Reopen, Full Audit History)

-- 1. Extend status CHECK constraints on complaints & complaint_status_history to include under_review & reopened.
ALTER TABLE public.complaints
  DROP CONSTRAINT IF EXISTS complaints_status_check,
  ADD CONSTRAINT complaints_status_check
    CHECK (status IN (
      'submitted', 'under_review', 'verified', 'assigned', 'in_progress',
      'resolved', 'rejected', 'reopened', 'cancelled'
    ));

ALTER TABLE public.complaint_status_history
  DROP CONSTRAINT IF EXISTS complaint_status_history_old_status_check,
  ADD CONSTRAINT complaint_status_history_old_status_check
    CHECK (old_status IS NULL OR old_status IN (
      'submitted', 'under_review', 'verified', 'assigned', 'in_progress',
      'resolved', 'rejected', 'reopened', 'cancelled'
    )),
  DROP CONSTRAINT IF EXISTS complaint_status_history_new_status_check,
  ADD CONSTRAINT complaint_status_history_new_status_check
    CHECK (new_status IN (
      'submitted', 'under_review', 'verified', 'assigned', 'in_progress',
      'resolved', 'rejected', 'reopened', 'cancelled'
    ));

-- 2. Add deadline & lifecycle milestone timestamps.
ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS under_review_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
  ADD COLUMN IF NOT EXISTS reopened_at timestamptz,
  ADD COLUMN IF NOT EXISTS due_at timestamptz;

ALTER TABLE public.collection_tasks
  ADD COLUMN IF NOT EXISTS due_at timestamptz;

CREATE INDEX IF NOT EXISTS complaints_due_at_open_idx
  ON public.complaints (due_at)
  WHERE due_at IS NOT NULL AND status NOT IN ('resolved', 'rejected', 'cancelled');

-- 3. Update status transition validator to support under_review & reopened transitions cleanly.
CREATE OR REPLACE FUNCTION public.pwm_validate_complaint_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'submitted' THEN
      RAISE EXCEPTION 'New complaints must start in submitted status';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD.status = 'submitted' AND NEW.status IN ('under_review', 'verified', 'rejected'))
    OR (OLD.status = 'under_review' AND NEW.status IN ('verified', 'rejected'))
    OR (OLD.status = 'reopened' AND NEW.status IN ('under_review', 'verified', 'rejected'))
    OR (OLD.status = 'verified' AND NEW.status IN ('assigned', 'rejected'))
    OR (OLD.status IN ('assigned', 'in_progress') AND NEW.status = 'verified')
    OR (OLD.status = 'assigned' AND NEW.status = 'in_progress')
    OR (OLD.status = 'in_progress' AND NEW.status = 'resolved')
    OR (OLD.status IN ('resolved', 'rejected') AND NEW.status = 'reopened')
  ) THEN
    RAISE EXCEPTION 'Invalid complaint status transition: % to %', OLD.status, NEW.status;
  END IF;

  IF NEW.status = 'assigned' AND NOT EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    WHERE t.complaint_id = NEW.id
      AND t.task_status = 'assigned'
  ) THEN
    RAISE EXCEPTION 'An assigned complaint must have an assigned collection task';
  END IF;

  IF NEW.status = 'in_progress' AND NOT EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    WHERE t.complaint_id = NEW.id
      AND t.task_status = 'in_progress'
  ) THEN
    RAISE EXCEPTION 'An in-progress complaint must have an in-progress collection task';
  END IF;

  IF NEW.status = 'resolved' AND NOT EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    JOIN public.collection_records AS r ON r.task_id = t.id
    WHERE t.complaint_id = NEW.id
      AND t.task_status = 'completed'
      AND r.after_image_path IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'A complaint can be resolved only after a task has verified completion evidence';
  END IF;

  RETURN NEW;
END;
$function$;

-- 4. Automatically stamp lifecycle milestone timestamps on status changes.
CREATE OR REPLACE FUNCTION public.pwm_complaints_stamp_lifecycle_times()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    CASE NEW.status
      WHEN 'under_review' THEN
        NEW.under_review_at := COALESCE(NEW.under_review_at, pg_catalog.now());
      WHEN 'verified' THEN
        NEW.verified_at := COALESCE(NEW.verified_at, pg_catalog.now());
      WHEN 'assigned' THEN
        NEW.assigned_at := pg_catalog.now();
      WHEN 'in_progress' THEN
        NEW.started_at := COALESCE(NEW.started_at, pg_catalog.now());
      WHEN 'resolved' THEN
        NEW.resolved_at := pg_catalog.now();
      WHEN 'reopened' THEN
        NEW.reopened_at := pg_catalog.now();
        NEW.resolved_at := NULL;
      ELSE
        NULL;
    END CASE;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_complaints_stamp_lifecycle_trigger ON public.complaints;
CREATE TRIGGER pwm_complaints_stamp_lifecycle_trigger
BEFORE UPDATE OF status ON public.complaints
FOR EACH ROW
EXECUTE FUNCTION public.pwm_complaints_stamp_lifecycle_times();

-- 5. Update citizen status notifications to include under_review & reopened.
CREATE OR REPLACE FUNCTION public.pwm_notify_complaint_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  notification_title text;
  notification_message text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  CASE NEW.status
    WHEN 'under_review' THEN
      notification_title := 'Complaint under review';
      notification_message := 'Complaint ' || NEW.complaint_number
        || ' is currently under administrator review.';
    WHEN 'verified' THEN
      notification_title := 'Complaint verified';
      notification_message := 'Your complaint ' || NEW.complaint_number
        || ' has been verified and is awaiting worker assignment.';
    WHEN 'assigned' THEN
      notification_title := 'Collection team assigned';
      notification_message := 'A field worker has been assigned to complaint '
        || NEW.complaint_number || '.';
    WHEN 'in_progress' THEN
      notification_title := 'Collection in progress';
      notification_message := 'Collection work has started on complaint '
        || NEW.complaint_number || '.';
    WHEN 'resolved' THEN
      notification_title := 'Complaint resolved';
      notification_message := 'Collection for complaint ' || NEW.complaint_number
        || ' has been verified and resolved. Please share your feedback.';
    WHEN 'rejected' THEN
      notification_title := 'Complaint rejected';
      notification_message := 'Complaint ' || NEW.complaint_number
        || ' was rejected. Reason: ' || COALESCE(NEW.rejection_reason, 'See portal notes.');
    WHEN 'reopened' THEN
      notification_title := 'Complaint reopened';
      notification_message := 'Complaint ' || NEW.complaint_number
        || ' has been reopened for administrative review.';
    ELSE
      notification_title := 'Complaint update';
      notification_message := 'The assignment for complaint '
        || NEW.complaint_number || ' changed. It is awaiting reassignment.';
  END CASE;

  INSERT INTO public.notifications (user_id, title, message, notification_type)
  VALUES (
    NEW.citizen_id,
    notification_title,
    notification_message,
    'complaint_update'
  );

  RETURN NEW;
END;
$function$;

-- 6. Audit activity_logs trigger for worker start/complete transitions.
CREATE OR REPLACE FUNCTION public.pwm_log_task_activity_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  complaint_ward_id uuid;
BEGIN
  IF NEW.task_status IS NOT DISTINCT FROM OLD.task_status THEN
    RETURN NEW;
  END IF;

  IF NEW.task_status NOT IN ('in_progress', 'completed') THEN
    RETURN NEW;
  END IF;

  SELECT c.ward_id INTO complaint_ward_id
  FROM public.complaints AS c
  WHERE c.id = NEW.complaint_id;

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    CASE NEW.task_status
      WHEN 'in_progress' THEN 'collection_task_started'
      ELSE 'collection_task_completed'
    END,
    'collection_task',
    NEW.id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'complaint_id', NEW.complaint_id,
      'worker_id', NEW.worker_id
    )
  );

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_collection_tasks_audit_log_update ON public.collection_tasks;
CREATE TRIGGER pwm_collection_tasks_audit_log_update
AFTER UPDATE OF task_status ON public.collection_tasks
FOR EACH ROW
EXECUTE FUNCTION public.pwm_log_task_activity_audit();

-- 7. RPCs: mark under review, expanded review, deadline setter, assign with deadline, direct reassign, and reopen.
CREATE OR REPLACE FUNCTION public.pwm_admin_mark_under_review(
  target_complaint_id uuid,
  review_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_status text;
  complaint_ward_id uuid;
  clean_note text;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to start complaint review';
  END IF;

  clean_note := NULLIF(pg_catalog.btrim(review_note), '');
  IF clean_note IS NOT NULL AND pg_catalog.char_length(clean_note) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Review note must be 1000 characters or fewer';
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
      MESSAGE = 'You are not authorized to review complaints in this ward';
  END IF;

  IF current_status NOT IN ('submitted', 'reopened') THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only submitted or reopened complaints can be moved to Under Review';
  END IF;

  PERFORM pg_catalog.set_config(
    'pwm.workflow_reason',
    COALESCE(clean_note, 'Moved to Under Review by an administrator.'),
    true
  );

  UPDATE public.complaints
  SET status = 'under_review',
      rejection_reason = NULL
  WHERE id = target_complaint_id;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'complaint_under_review',
    'complaint',
    target_complaint_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'previous_status', current_status,
      'note', clean_note
    )
  );
END;
$function$;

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

  IF review_reason IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(review_reason)) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'The review note must be 1000 characters or fewer';
  END IF;

  IF NOT approve THEN
    rejection_detail := NULLIF(pg_catalog.btrim(review_reason), '');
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

  IF current_status NOT IN ('submitted', 'under_review', 'reopened', 'verified') THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only submitted, under-review, reopened, or verified complaints can be reviewed';
  END IF;

  IF approve AND current_status IN ('submitted', 'under_review', 'reopened') THEN
    PERFORM pg_catalog.set_config(
      'pwm.workflow_reason',
      COALESCE(NULLIF(pg_catalog.btrim(review_reason), ''), 'Verified by an administrator.'),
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
        'previous_status', current_status,
        'review_reason', NULLIF(pg_catalog.btrim(review_reason), '')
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
        'previous_status', current_status,
        'rejection_reason', rejection_detail
      )
    );
  ELSE
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'This complaint has already been verified';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_set_complaint_deadline(
  target_complaint_id uuid,
  target_due_at timestamptz DEFAULT NULL,
  deadline_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  complaint_ward_id uuid;
  complaint_num text;
  previous_due timestamptz;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to set a complaint deadline';
  END IF;

  SELECT ward_id, complaint_number, due_at
  INTO complaint_ward_id, complaint_num, previous_due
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

  UPDATE public.complaints
  SET due_at = target_due_at
  WHERE id = target_complaint_id;

  UPDATE public.collection_tasks
  SET due_at = target_due_at
  WHERE complaint_id = target_complaint_id
    AND task_status IN ('assigned', 'in_progress');

  INSERT INTO public.notifications (user_id, title, message, notification_type)
  SELECT
    w.profile_id,
    'Task deadline updated',
    CASE
      WHEN target_due_at IS NULL THEN 'Deadline cleared for ' || complaint_num || '.'
      ELSE 'Completion deadline set for ' || complaint_num || '.'
    END,
    'task_assignment'
  FROM public.collection_tasks AS t
  JOIN public.workers AS w ON w.id = t.worker_id
  WHERE t.complaint_id = target_complaint_id
    AND t.task_status IN ('assigned', 'in_progress');

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'complaint_deadline_set',
    'complaint',
    target_complaint_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'previous_due_at', previous_due,
      'new_due_at', target_due_at,
      'note', NULLIF(pg_catalog.btrim(deadline_note), '')
    )
  );
END;
$function$;

DROP FUNCTION IF EXISTS public.pwm_admin_assign_complaint(uuid, uuid, text);
CREATE FUNCTION public.pwm_admin_assign_complaint(
  target_complaint_id uuid,
  target_worker_id uuid,
  assignment_reason text DEFAULT NULL,
  target_due_at timestamptz DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  complaint_status text;
  complaint_ward_id uuid;
  complaint_due timestamptz;
  worker_profile_id uuid;
  worker_ward_id uuid;
  worker_availability text;
  created_task_id uuid;
  reason text;
  effective_due timestamptz;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to assign a worker';
  END IF;

  IF target_worker_id IS NULL
    OR (assignment_reason IS NOT NULL
      AND pg_catalog.char_length(pg_catalog.btrim(assignment_reason)) > 1000) THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Invalid worker assignment values';
  END IF;

  SELECT status, ward_id, due_at
  INTO complaint_status, complaint_ward_id, complaint_due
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

  effective_due := COALESCE(target_due_at, complaint_due);
  IF target_due_at IS NOT NULL THEN
    UPDATE public.complaints
    SET due_at = target_due_at
    WHERE id = target_complaint_id;
  END IF;

  reason := NULLIF(pg_catalog.btrim(assignment_reason), '');
  PERFORM pg_catalog.set_config(
    'pwm.workflow_reason',
    COALESCE(reason, 'Assigned by an administrator.'),
    true
  );

  UPDATE public.workers
  SET availability_status = 'unavailable'
  WHERE id = target_worker_id;

  INSERT INTO public.collection_tasks (complaint_id, worker_id, assigned_by, due_at)
  VALUES (target_complaint_id, target_worker_id, auth.uid(), effective_due)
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
      'due_at', effective_due,
      'assignment_reason', reason
    )
  );

  RETURN created_task_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_admin_reassign_complaint(
  target_complaint_id uuid,
  next_worker_id uuid,
  reassign_reason text,
  next_due_at timestamptz DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  complaint_status text;
  complaint_ward_id uuid;
  complaint_due timestamptz;
  complaint_num text;
  old_task_id uuid;
  old_worker_id uuid;
  old_worker_profile_id uuid;
  new_worker_profile_id uuid;
  new_worker_availability text;
  new_worker_ward_id uuid;
  created_task_id uuid;
  clean_reason text;
  effective_due timestamptz;
BEGIN
  IF NOT public.pwm_is_active_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An active administrator is required to reassign a task';
  END IF;

  clean_reason := NULLIF(pg_catalog.btrim(reassign_reason), '');
  IF clean_reason IS NULL OR pg_catalog.char_length(clean_reason) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'A reassignment reason of 1 to 1000 characters is required';
  END IF;

  SELECT status, ward_id, due_at, complaint_number
  INTO complaint_status, complaint_ward_id, complaint_due, complaint_num
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  IF NOT public.pwm_can_manage_ward(complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'You are not authorized to reassign complaints in this ward';
  END IF;

  IF complaint_status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only assigned or in-progress complaints can be reassigned directly';
  END IF;

  SELECT t.id, t.worker_id, w.profile_id
  INTO old_task_id, old_worker_id, old_worker_profile_id
  FROM public.collection_tasks AS t
  JOIN public.workers AS w ON w.id = t.worker_id
  WHERE t.complaint_id = target_complaint_id
    AND t.task_status IN ('assigned', 'in_progress')
  ORDER BY t.assigned_at DESC
  LIMIT 1
  FOR UPDATE OF t;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'No active collection task was found to reassign';
  END IF;

  IF old_worker_id = next_worker_id THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Choose a different field worker when reassigning';
  END IF;

  SELECT w.profile_id, w.availability_status, w.ward_id
  INTO new_worker_profile_id, new_worker_availability, new_worker_ward_id
  FROM public.workers AS w
  JOIN public.profiles AS p ON p.id = w.profile_id
  WHERE w.id = next_worker_id
    AND p.role = 'worker'
    AND p.account_status = 'active'
  FOR UPDATE OF w;

  IF NOT FOUND OR new_worker_availability <> 'available' THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Choose an active, available replacement worker';
  END IF;

  IF NOT public.pwm_is_super_admin() AND (new_worker_ward_id IS DISTINCT FROM complaint_ward_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Ward administrators can only assign workers belonging to the complaint ward';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.collection_tasks AS t
    WHERE t.worker_id = next_worker_id
      AND t.task_status IN ('assigned', 'in_progress')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'The selected replacement worker already has an active task';
  END IF;

  effective_due := COALESCE(next_due_at, complaint_due);
  IF next_due_at IS NOT NULL THEN
    UPDATE public.complaints
    SET due_at = next_due_at
    WHERE id = target_complaint_id;
  END IF;

  -- Cancel current task -> returns complaint briefly to verified and frees previous worker.
  PERFORM pg_catalog.set_config('pwm.workflow_reason', clean_reason, true);
  UPDATE public.collection_tasks
  SET task_status = 'cancelled'
  WHERE id = old_task_id;

  UPDATE public.workers
  SET availability_status = CASE
    WHEN EXISTS (
      SELECT 1 FROM public.collection_tasks AS t
      WHERE t.worker_id = old_worker_id AND t.task_status IN ('assigned', 'in_progress')
    ) THEN 'unavailable'
    ELSE 'available'
  END
  WHERE id = old_worker_id
    AND availability_status <> 'on_leave';

  -- Assign replacement worker.
  UPDATE public.workers
  SET availability_status = 'unavailable'
  WHERE id = next_worker_id;

  INSERT INTO public.collection_tasks (complaint_id, worker_id, assigned_by, due_at)
  VALUES (target_complaint_id, next_worker_id, auth.uid(), effective_due)
  RETURNING id INTO created_task_id;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);

  INSERT INTO public.notifications (user_id, title, message, notification_type)
  VALUES
    (
      old_worker_profile_id,
      'Task reassigned',
      'Your assignment for ' || complaint_num || ' was reassigned. Reason: ' || clean_reason,
      'task_assignment'
    ),
    (
      new_worker_profile_id,
      'New collection task',
      'Complaint ' || complaint_num || ' has been assigned to you.',
      'task_assignment'
    );

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'collection_task_reassigned',
    'collection_task',
    created_task_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'complaint_id', target_complaint_id,
      'previous_task_id', old_task_id,
      'previous_worker_id', old_worker_id,
      'new_worker_id', next_worker_id,
      'due_at', effective_due,
      'reason', clean_reason
    )
  );

  RETURN created_task_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pwm_reopen_complaint(
  target_complaint_id uuid,
  reopen_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  current_status text;
  complaint_ward_id uuid;
  complaint_owner_id uuid;
  complaint_num text;
  clean_reason text;
  is_admin_caller boolean;
  is_citizen_owner boolean;
BEGIN
  clean_reason := NULLIF(pg_catalog.btrim(reopen_reason), '');
  IF clean_reason IS NULL OR pg_catalog.char_length(clean_reason) > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'Provide a clear reason (1 to 1000 characters) for reopening';
  END IF;

  SELECT status, ward_id, citizen_id, complaint_number
  INTO current_status, complaint_ward_id, complaint_owner_id, complaint_num
  FROM public.complaints
  WHERE id = target_complaint_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Complaint not found';
  END IF;

  is_admin_caller := public.pwm_is_active_admin() AND public.pwm_can_manage_ward(complaint_ward_id);
  is_citizen_owner := (complaint_owner_id = auth.uid() AND public.pwm_is_active_citizen());

  IF NOT (is_admin_caller OR is_citizen_owner) THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Only authorized administrators or the reporting citizen can reopen this complaint';
  END IF;

  IF current_status NOT IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION USING ERRCODE = '55000',
      MESSAGE = 'Only resolved or rejected complaints can be reopened';
  END IF;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', clean_reason, true);

  UPDATE public.complaints
  SET status = 'reopened',
      rejection_reason = NULL
  WHERE id = target_complaint_id;

  PERFORM pg_catalog.set_config('pwm.workflow_reason', '', true);

  INSERT INTO public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'complaint_reopened',
    'complaint',
    target_complaint_id,
    pg_catalog.jsonb_build_object(
      'ward_id', complaint_ward_id,
      'previous_status', current_status,
      'reopened_by_role', CASE WHEN is_admin_caller THEN 'admin' ELSE 'citizen' END,
      'reason', clean_reason
    )
  );

  -- Notify responsible ward admins / super admins when reopened by a citizen.
  IF NOT is_admin_caller THEN
    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT DISTINCT p.id,
      'Complaint reopened by citizen',
      'Complaint ' || complaint_num || ' was reopened. Reason: ' || clean_reason,
      'complaint_update'
    FROM public.profiles AS p
    LEFT JOIN public.ward_admins AS wa ON wa.profile_id = p.id
    WHERE p.account_status = 'active'
      AND (
        p.role IN ('super_admin', 'admin')
        OR (p.role = 'ward_admin' AND wa.ward_id = complaint_ward_id)
      );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.pwm_admin_mark_under_review(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_admin_review_complaint(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_admin_set_complaint_deadline(uuid, timestamptz, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_admin_assign_complaint(uuid, uuid, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_admin_reassign_complaint(uuid, uuid, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_reopen_complaint(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pwm_log_task_activity_audit() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pwm_admin_mark_under_review(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_review_complaint(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_set_complaint_deadline(uuid, timestamptz, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_assign_complaint(uuid, uuid, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_admin_reassign_complaint(uuid, uuid, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pwm_reopen_complaint(uuid, text) TO authenticated;

COMMIT;

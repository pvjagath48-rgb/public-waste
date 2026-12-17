BEGIN;

-- Per-user notification controls. Defaults are opt-in for every supported event.
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  complaint_updates boolean NOT NULL DEFAULT true,
  task_assignments boolean NOT NULL DEFAULT true,
  schedule_updates boolean NOT NULL DEFAULT true,
  system_alerts boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_preferences FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notification_preferences TO authenticated;

DROP POLICY IF EXISTS notification_preferences_self ON public.notification_preferences;
CREATE POLICY notification_preferences_self
ON public.notification_preferences
FOR ALL TO authenticated
USING (user_id = auth.uid() AND public.pwm_is_active_user())
WITH CHECK (user_id = auth.uid() AND public.pwm_is_active_user());

DROP TRIGGER IF EXISTS pwm_notification_preferences_set_updated_at ON public.notification_preferences;
CREATE TRIGGER pwm_notification_preferences_set_updated_at
BEFORE UPDATE ON public.notification_preferences
FOR EACH ROW EXECUTE FUNCTION public.pwm_set_updated_at();

CREATE INDEX IF NOT EXISTS notification_preferences_updated_idx
  ON public.notification_preferences (updated_at DESC);

-- Central guard for every trigger/function that inserts into notifications:
-- respect opt-out preferences and suppress identical event copies arriving within
-- a short retry window. This is deliberately user-scoped and does not broaden RLS.
CREATE OR REPLACE FUNCTION public.pwm_notification_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  duplicate_found boolean;
  enabled boolean := true;
BEGIN
  SELECT CASE NEW.notification_type
    WHEN 'complaint_update' THEN coalesce(np.complaint_updates, true)
    WHEN 'task_assignment' THEN coalesce(np.task_assignments, true)
    WHEN 'schedule_update' THEN coalesce(np.schedule_updates, true)
    WHEN 'system' THEN coalesce(np.system_alerts, true)
    ELSE true
  END
  INTO enabled
  FROM public.notification_preferences AS np
  WHERE np.user_id = NEW.user_id;

  IF NOT coalesce(enabled, true) THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.notifications AS n
    WHERE n.user_id = NEW.user_id
      AND n.notification_type = NEW.notification_type
      AND n.title = NEW.title
      AND n.message = NEW.message
      AND n.created_at >= now() - interval '5 minutes'
  ) INTO duplicate_found;

  IF duplicate_found THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_notifications_insert_guard ON public.notifications;
CREATE TRIGGER pwm_notifications_insert_guard
BEFORE INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.pwm_notification_insert_guard();

CREATE INDEX IF NOT EXISTS notifications_user_history_idx
  ON public.notifications (user_id, created_at DESC, id DESC);

-- Operational alerts for administrators. Ward Admin recipients are derived from
-- ward_admins; no client-supplied ward or recipient is trusted.
CREATE OR REPLACE FUNCTION public.pwm_notify_admins_on_priority_complaint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.priority IN ('high', 'urgent')
    AND (TG_OP = 'INSERT' OR OLD.priority IS DISTINCT FROM NEW.priority) THEN
    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT DISTINCT p.id, 'High-priority complaint',
      'Complaint ' || NEW.complaint_number || ' is marked ' || NEW.priority || ' priority.',
      'complaint_update'
    FROM public.profiles AS p
    LEFT JOIN public.ward_admins AS wa ON wa.profile_id = p.id
    WHERE p.account_status = 'active'
      AND (p.role IN ('super_admin', 'admin') OR (p.role = 'ward_admin' AND wa.ward_id = NEW.ward_id));
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_complaints_notify_priority_admins ON public.complaints;
CREATE TRIGGER pwm_complaints_notify_priority_admins
AFTER INSERT OR UPDATE OF priority ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.pwm_notify_admins_on_priority_complaint();

CREATE OR REPLACE FUNCTION public.pwm_notify_admins_on_unassigned_complaint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.collection_tasks AS t WHERE t.complaint_id = NEW.id)
    AND NEW.status IN ('submitted', 'under_review', 'verified') THEN
    INSERT INTO public.notifications (user_id, title, message, notification_type)
    SELECT DISTINCT p.id, 'Unassigned complaint',
      'Complaint ' || NEW.complaint_number || ' is awaiting worker assignment.',
      'complaint_update'
    FROM public.profiles AS p
    LEFT JOIN public.ward_admins AS wa ON wa.profile_id = p.id
    WHERE p.account_status = 'active'
      AND (p.role IN ('super_admin', 'admin') OR (p.role = 'ward_admin' AND wa.ward_id = NEW.ward_id));
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_complaints_notify_unassigned_admins ON public.complaints;
CREATE TRIGGER pwm_complaints_notify_unassigned_admins
AFTER INSERT OR UPDATE OF status ON public.complaints
FOR EACH ROW EXECUTE FUNCTION public.pwm_notify_admins_on_unassigned_complaint();

-- Keep the existing Realtime publication safe to run on projects where it exists.
DO $migration$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notification_preferences'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notification_preferences;
  END IF;
END;
$migration$;

COMMIT;

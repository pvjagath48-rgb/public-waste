BEGIN;

CREATE FUNCTION public.pwm_get_citizen_collection_records(target_complaint_id uuid)
RETURNS TABLE (
  id uuid,
  waste_quantity numeric,
  quantity_unit text,
  collection_remarks text,
  before_image_path text,
  after_image_path text,
  collected_at timestamptz,
  completed_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    r.id,
    r.waste_quantity,
    r.quantity_unit,
    r.collection_remarks,
    r.before_image_path,
    r.after_image_path,
    r.created_at,
    t.completed_at
  FROM public.complaints AS c
  JOIN public.collection_tasks AS t ON t.complaint_id = c.id
  JOIN public.collection_records AS r ON r.task_id = t.id
  WHERE c.id = target_complaint_id
    AND c.citizen_id = auth.uid()
    AND c.status = 'resolved'
    AND t.task_status = 'completed'
    AND public.pwm_is_active_citizen()
  ORDER BY r.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.pwm_get_citizen_collection_records(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pwm_get_citizen_collection_records(uuid)
  TO authenticated;

COMMIT;


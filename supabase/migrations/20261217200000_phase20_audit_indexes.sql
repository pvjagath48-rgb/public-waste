BEGIN;

-- Phase 20 query audit: scoped feeds, complaint history, task ownership, and
-- collection evidence all use the same compound predicates as the application.
CREATE INDEX IF NOT EXISTS complaints_citizen_created_idx
  ON public.complaints (citizen_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS complaints_ward_created_idx
  ON public.complaints (ward_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS complaints_category_created_idx
  ON public.complaints (category_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS complaints_status_created_idx
  ON public.complaints (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS complaint_history_complaint_changed_idx
  ON public.complaint_status_history (complaint_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS complaint_images_complaint_created_idx
  ON public.complaint_images (complaint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS collection_tasks_worker_status_assigned_idx
  ON public.collection_tasks (worker_id, task_status, assigned_at DESC);
CREATE INDEX IF NOT EXISTS collection_tasks_complaint_status_idx
  ON public.collection_tasks (complaint_id, task_status, assigned_at DESC);
CREATE INDEX IF NOT EXISTS collection_records_task_created_idx
  ON public.collection_records (task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_logs_entity_created_idx
  ON public.activity_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS worker_locations_worker_updated_idx
  ON public.worker_locations (worker_id, last_updated_at DESC);

COMMIT;

import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase.ts'

const uuid = z.string().uuid()

const summarySchema = z.object({
  total_wards: z.coerce.number().int().nonnegative(),
  total_citizens: z.coerce.number().int().nonnegative(),
  total_workers: z.coerce.number().int().nonnegative(),
  total_complaints: z.coerce.number().int().nonnegative(),
  pending_complaints: z.coerce.number().int().nonnegative(),
  in_progress_complaints: z.coerce.number().int().nonnegative(),
  resolved_complaints: z.coerce.number().int().nonnegative(),
  assigned_tasks: z.coerce.number().int().nonnegative(),
  completed_tasks: z.coerce.number().int().nonnegative(),
  active_workers: z.coerce.number().int().nonnegative(),
  collection_records: z.coerce.number().int().nonnegative(),
  collected_kg: z.coerce.number().nonnegative(),
})

const wardSchema = z.object({
  ward_id: uuid,
  ward_number: z.coerce.number().int(),
  ward_name: z.string(),
  citizens: z.coerce.number().int().nonnegative(),
  workers: z.coerce.number().int().nonnegative(),
  complaints: z.coerce.number().int().nonnegative(),
  pending: z.coerce.number().int().nonnegative(),
  in_progress: z.coerce.number().int().nonnegative(),
  resolved: z.coerce.number().int().nonnegative(),
  assigned_tasks: z.coerce.number().int().nonnegative(),
  completed_tasks: z.coerce.number().int().nonnegative(),
  collected_kg: z.coerce.number().nonnegative(),
  center_lat: z.coerce.number().nullable(),
  center_lng: z.coerce.number().nullable(),
  boundary_geojson: z.unknown().nullable(),
})

const pointSchema = z.object({
  id: uuid,
  complaint_number: z.string(),
  latitude: z.coerce.number(),
  longitude: z.coerce.number(),
  status: z.string(),
  title: z.string(),
  ward: z.string(),
})

const activitySchema = z.object({
  id: uuid,
  actor_id: uuid.nullable(),
  action: z.string(),
  entity_type: z.string(),
  entity_id: uuid,
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
})

const notificationSchema = z.object({
  id: uuid,
  title: z.string(),
  message: z.string(),
  notification_type: z.string(),
  is_read: z.boolean(),
  created_at: z.string(),
})

const workerSchema = z.object({
  worker_id: uuid,
  worker: z.string(),
  assigned: z.coerce.number().int().nonnegative(),
  completed: z.coerce.number().int().nonnegative(),
  collected_kg: z.coerce.number().nonnegative(),
})

export type WardAdminDashboard = {
  fromDate: string
  toDate: string
  summary: z.infer<typeof summarySchema>
  assignedWards: z.infer<typeof wardSchema>[]
  monthlyTrends: Array<{
    month: string
    complaints: number
    resolved: number
    collections: number
  }>
  workerPerformance: z.infer<typeof workerSchema>[]
  complaintPoints: z.infer<typeof pointSchema>[]
  recentActivities: z.infer<typeof activitySchema>[]
  recentNotifications: z.infer<typeof notificationSchema>[]
}

export async function getWardAdminDashboard(
  fromDate: string,
  toDate: string,
): Promise<WardAdminDashboard> {
  const dates = z
    .object({ fromDate: z.string().date(), toDate: z.string().date() })
    .parse({ fromDate, toDate })
  if (dates.fromDate > dates.toDate) {
    throw new Error('The dashboard start date must be before the end date.')
  }

  const { data, error } = await getSupabaseClient().rpc('pwm_get_ward_admin_dashboard', {
    from_date: dates.fromDate,
    to_date: dates.toDate,
  })
  if (error) throw error

  const raw = z
    .object({
      from_date: z.string(),
      to_date: z.string(),
      summary: summarySchema,
      assigned_wards: z.array(wardSchema),
      monthly_trends: z.array(
        z.object({
          month: z.string(),
          complaints: z.coerce.number().int(),
          resolved: z.coerce.number().int(),
          collections: z.coerce.number().int(),
        }),
      ),
      worker_performance: z.array(workerSchema),
      complaint_points: z.array(pointSchema),
      recent_activities: z.array(activitySchema),
      recent_notifications: z.array(notificationSchema),
    })
    .parse(data)

  return {
    fromDate: raw.from_date,
    toDate: raw.to_date,
    summary: raw.summary,
    assignedWards: raw.assigned_wards,
    monthlyTrends: raw.monthly_trends,
    workerPerformance: raw.worker_performance,
    complaintPoints: raw.complaint_points,
    recentActivities: raw.recent_activities,
    recentNotifications: raw.recent_notifications,
  }
}

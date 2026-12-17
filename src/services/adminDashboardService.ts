import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase.ts'

const uuid = z.string().uuid()

const summarySchema = z.object({
  total_wards: z.coerce.number().int().nonnegative(),
  total_citizens: z.coerce.number().int().nonnegative(),
  total_workers: z.coerce.number().int().nonnegative(),
  total_complaints: z.coerce.number().int().nonnegative(),
  pending_complaints: z.coerce.number().int().nonnegative(),
  verified_complaints: z.coerce.number().int().nonnegative(),
  assigned_complaints: z.coerce.number().int().nonnegative(),
  in_progress_complaints: z.coerce.number().int().nonnegative(),
  resolved_complaints: z.coerce.number().int().nonnegative(),
  rejected_complaints: z.coerce.number().int().nonnegative(),
  active_workers: z.coerce.number().int().nonnegative(),
  collection_records: z.coerce.number().int().nonnegative(),
  total_waste_collected_kg: z.coerce.number().nonnegative(),
  mixed_unit_records: z.coerce.number().int().nonnegative(),
})

const wardSchema = z.object({
  ward_id: uuid,
  ward_number: z.coerce.number().int(),
  ward_name: z.string(),
  citizens: z.coerce.number().int().nonnegative(),
  workers: z.coerce.number().int().nonnegative(),
  complaints: z.coerce.number().int().nonnegative(),
  pending: z.coerce.number().int().nonnegative(),
  verified: z.coerce.number().int().nonnegative(),
  assigned: z.coerce.number().int().nonnegative(),
  in_progress: z.coerce.number().int().nonnegative(),
  resolved: z.coerce.number().int().nonnegative(),
  rejected: z.coerce.number().int().nonnegative(),
  collection_records: z.coerce.number().int().nonnegative(),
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

export interface SuperAdminDashboard {
  fromDate: string
  toDate: string
  summary: z.infer<typeof summarySchema>
  wardComparison: z.infer<typeof wardSchema>[]
  monthlyTrends: Array<{
    month: string
    complaints: number
    resolved: number
    collections: number
  }>
  categoryBreakdown: Array<{ category: string; complaints: number }>
  workerPerformance: Array<{
    worker_id: string
    worker: string
    assigned: number
    completed: number
    collected_kg: number
  }>
  complaintPoints: z.infer<typeof pointSchema>[]
  recentActivities: z.infer<typeof activitySchema>[]
  recentNotifications: z.infer<typeof notificationSchema>[]
}

function assertError(error: { message: string } | null): void {
  if (error) throw error
}

export async function getSuperAdminDashboard(
  fromDate: string,
  toDate: string,
): Promise<SuperAdminDashboard> {
  const parsedDates = z
    .object({ fromDate: z.string().date(), toDate: z.string().date() })
    .parse({
      fromDate,
      toDate,
    })
  if (parsedDates.fromDate > parsedDates.toDate) {
    throw new Error('The dashboard start date must be before the end date.')
  }

  const { data, error } = await getSupabaseClient().rpc('pwm_get_super_admin_dashboard', {
    from_date: parsedDates.fromDate,
    to_date: parsedDates.toDate,
  })
  assertError(error)

  const raw = z
    .object({
      from_date: z.string(),
      to_date: z.string(),
      summary: summarySchema,
      ward_comparison: z.array(wardSchema),
      monthly_trends: z.array(
        z.object({
          month: z.string(),
          complaints: z.coerce.number().int(),
          resolved: z.coerce.number().int(),
          collections: z.coerce.number().int(),
        }),
      ),
      category_breakdown: z.array(
        z.object({ category: z.string(), complaints: z.coerce.number().int() }),
      ),
      worker_performance: z.array(
        z.object({
          worker_id: uuid,
          worker: z.string(),
          assigned: z.coerce.number().int(),
          completed: z.coerce.number().int(),
          collected_kg: z.coerce.number(),
        }),
      ),
      complaint_points: z.array(pointSchema),
      recent_activities: z.array(activitySchema),
      recent_notifications: z.array(notificationSchema),
    })
    .parse(data)

  return {
    fromDate: raw.from_date,
    toDate: raw.to_date,
    summary: raw.summary,
    wardComparison: raw.ward_comparison,
    monthlyTrends: raw.monthly_trends,
    categoryBreakdown: raw.category_breakdown,
    workerPerformance: raw.worker_performance,
    complaintPoints: raw.complaint_points,
    recentActivities: raw.recent_activities,
    recentNotifications: raw.recent_notifications,
  }
}

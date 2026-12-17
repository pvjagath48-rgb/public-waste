import { format } from 'date-fns'
import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase.ts'
import type {
  DuplicateComplaintCandidate,
  SmartBinRecord,
  WardBoundaryGeoJson,
  WardMatchMethod,
  WardRecord,
} from '../types/waste.ts'
import type { UserProfile } from './authService.ts'

import {
  avatarFileSchema,
  MAX_AVATAR_BYTES,
  PROFILE_AVATARS_BUCKET,
} from '../utils/citizenProfileRules.ts'

export { MAX_AVATAR_BYTES, PROFILE_AVATARS_BUCKET }
export const COMPLAINT_EVIDENCE_BUCKET = 'pwm-complaint-evidence'
export const COMPLAINT_IMAGES_BUCKET = 'complaint-images'
export const MAX_EVIDENCE_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_EVIDENCE_IMAGES = 5
const allowedEvidenceMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

export const complaintStatuses = [
  'submitted',
  'under_review',
  'verified',
  'assigned',
  'in_progress',
  'resolved',
  'rejected',
  'reopened',
  'cancelled',
] as const

export type ComplaintStatus = (typeof complaintStatuses)[number]

export interface ComplaintRecord {
  id: string
  complaint_number: string
  citizen_id: string
  category_id: string
  ward_id: string
  title: string
  description: string
  latitude: number | null
  longitude: number | null
  location_accuracy_m: number | null
  address: string | null
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: ComplaintStatus
  rejection_reason: string | null
  ward_match_method: WardMatchMethod
  ward_verified: boolean
  ai_suggested_category: string | null
  ai_confidence: number | null
  ai_waste_tags: string[] | null
  duplicate_of_complaint_id: string | null
  qr_bin_id: string | null
  source_channel: 'web' | 'qr' | 'pwa' | 'mobile'
  incident_at: string
  under_review_at: string | null
  verified_at: string | null
  assigned_at: string | null
  started_at: string | null
  resolved_at: string | null
  reopened_at: string | null
  due_at: string | null
  created_at: string
  updated_at: string
}

export interface DashboardSummary {
  total: number
  pending: number
  inProgress: number
  resolved: number
  unreadNotifications: number
  recentComplaints: ComplaintRecord[]
}

export interface CitizenWardStatistics {
  wardNumber: number
  wardName: string
  complaints30d: number
  resolved30d: number
  collectedKg: number
  cleanlinessScore: number | null
}

export interface ComplaintListResult {
  complaints: ComplaintRecord[]
  total: number
}

export interface WasteCategory {
  id: string
  name: string
  description: string | null
}

export interface CollectionSchedule {
  id: string
  wardId: string
  wardNumber: number
  wardName: string
  categoryId: string
  categoryName: string
  scheduledDate: string
  scheduledTime: string
  vehicleNumber: string | null
  routeNotes: string | null
  collectionArea: string | null
  taskDeadline: string | null
  latitude: number | null
  longitude: number | null
}

export interface ComplaintDetail {
  complaint: ComplaintRecord
  categoryName: string
  wardNumber: number
  wardName: string
  images: Array<{ id: string; created_at: string; url: string | null }>
  timeline: StatusHistoryRecord[]
  collectionRecords: Array<
    CollectionRecord & { beforeUrl: string | null; afterUrl: string | null }
  >
  feedback: FeedbackRecord | null
  evidenceWarnings: number
}

export interface StatusHistoryRecord {
  id: string
  old_status: ComplaintStatus | null
  new_status: ComplaintStatus
  change_reason: string | null
  changed_at: string
}

export interface CollectionRecord {
  id: string
  waste_quantity: number
  quantity_unit: 'kg' | 'tonne' | 'bag' | 'm3'
  collection_remarks: string | null
  before_image_path: string | null
  after_image_path: string | null
  collected_at: string
  completed_at: string | null
}

export interface FeedbackRecord {
  complaint_id: string
  rating: number
  comments: string | null
  created_at: string
}

export interface CitizenNotification {
  id: string
  title: string
  message: string
  notification_type:
    | 'complaint_update'
    | 'task_assignment'
    | 'schedule_update'
    | 'system'
    | 'duplicate_alert'
    | 'smart_bin_alert'
  is_read: boolean
  created_at: string
}

export interface NotificationPreferences {
  user_id: string
  complaint_updates: boolean
  task_assignments: boolean
  schedule_updates: boolean
  system_alerts: boolean
}

const complaintSchema = z
  .object({
    id: z.string().uuid(),
    complaint_number: z.string(),
    citizen_id: z.string().uuid(),
    category_id: z.string().uuid(),
    ward_id: z.string().uuid(),
    title: z.string(),
    description: z.string(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    location_accuracy_m: z.number().nullable().optional().default(null),
    address: z.string().nullable(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']),
    status: z.enum(complaintStatuses),
    rejection_reason: z.string().nullable(),
    ward_match_method: z
      .enum(['gps_boundary', 'manual', 'profile_default', 'qr_bin', 'admin_verified'])
      .optional()
      .default('profile_default'),
    ward_verified: z.boolean().optional().default(false),
    ai_suggested_category: z.string().nullable().optional().default(null),
    ai_confidence: z.coerce.number().nullable().optional().default(null),
    ai_waste_tags: z.array(z.string()).nullable().optional().default(null),
    duplicate_of_complaint_id: z.string().uuid().nullable().optional().default(null),
    qr_bin_id: z.string().uuid().nullable().optional().default(null),
    source_channel: z.enum(['web', 'qr', 'pwa', 'mobile']).optional().default('web'),
    incident_at: z.string().optional(),
    under_review_at: z.string().nullable().optional().default(null),
    verified_at: z.string().nullable().optional().default(null),
    assigned_at: z.string().nullable().optional().default(null),
    started_at: z.string().nullable().optional().default(null),
    resolved_at: z.string().nullable().optional().default(null),
    reopened_at: z.string().nullable().optional().default(null),
    due_at: z.string().nullable().optional().default(null),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .transform((row) => ({
    ...row,
    incident_at: row.incident_at ?? row.created_at,
  }))

const categorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
})

const geoJsonSchema: z.ZodType<WardBoundaryGeoJson | null> = z
  .object({
    type: z.enum(['Polygon', 'MultiPolygon', 'Feature']),
    coordinates: z.unknown().optional(),
    geometry: z
      .object({
        type: z.enum(['Polygon', 'MultiPolygon']),
        coordinates: z.unknown(),
      })
      .optional(),
    properties: z.record(z.string(), z.unknown()).optional(),
  })
  .nullable()

const fullWardSchema = z.object({
  id: z.string().uuid(),
  ward_number: z.number().int().positive(),
  ward_name: z.string(),
  ward_code: z.string().nullable().optional().default(null),
  description: z.string().nullable().optional().default(null),
  boundary_geojson: geoJsonSchema.optional().default(null),
  center_lat: z.number().nullable().optional().default(null),
  center_lng: z.number().nullable().optional().default(null),
  radius_meters: z.number().int().nullable().optional().default(null),
  area_sq_km: z.coerce.number().nullable().optional().default(null),
  population_estimate: z.number().int().nullable().optional().default(null),
  is_active: z.boolean().optional().default(true),
  deactivated_at: z.string().nullable().optional().default(null),
})

const scheduleSchema = z.object({
  id: z.string().uuid(),
  ward_id: z.string().uuid(),
  category_id: z.string().uuid(),
  scheduled_date: z.string(),
  scheduled_time: z.string(),
  vehicle_number: z.string().nullable().optional().default(null),
  route_notes: z.string().nullable().optional().default(null),
  collection_area: z.string().nullable().optional().default(null),
  task_deadline: z.string().nullable().optional().default(null),
  latitude: z.number().nullable().optional().default(null),
  longitude: z.number().nullable().optional().default(null),
})

const historySchema = z.object({
  id: z.string().uuid(),
  old_status: z.enum(complaintStatuses).nullable(),
  new_status: z.enum(complaintStatuses),
  change_reason: z.string().nullable(),
  changed_at: z.string(),
})

const complaintImageSchema = z.object({
  id: z.string().uuid(),
  storage_path: z.string(),
  created_at: z.string(),
})

const collectionRecordSchema = z.object({
  id: z.string().uuid(),
  waste_quantity: z.coerce.number().positive(),
  quantity_unit: z.enum(['kg', 'tonne', 'bag', 'm3']),
  collection_remarks: z.string().nullable(),
  before_image_path: z.string().nullable(),
  after_image_path: z.string().nullable(),
  collected_at: z.string(),
  completed_at: z.string().nullable(),
})

const feedbackSchema = z.object({
  complaint_id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comments: z.string().nullable(),
  created_at: z.string(),
})

const notificationSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  message: z.string(),
  notification_type: z.enum([
    'complaint_update',
    'task_assignment',
    'schedule_update',
    'system',
    'duplicate_alert',
    'smart_bin_alert',
  ]),
  is_read: z.boolean(),
  created_at: z.string(),
})

const notificationPreferencesSchema = z.object({
  user_id: z.string().uuid(),
  complaint_updates: z.boolean(),
  task_assignments: z.boolean(),
  schedule_updates: z.boolean(),
  system_alerts: z.boolean(),
})

const profileSchema = z.object({
  id: z.string().uuid(),
  full_name: z.string().nullable(),
  email: z.string().email(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  ward_id: z.string().uuid().nullable(),
  avatar_path: z.string().nullable().optional().default(null),
  home_latitude: z.number().nullable().optional().default(null),
  home_longitude: z.number().nullable().optional().default(null),
  home_accuracy_m: z.number().nullable().optional().default(null),
  ward_verified: z.boolean().optional().default(false),
  role: z.enum(['citizen', 'worker', 'ward_admin', 'super_admin', 'admin']),
  account_status: z.enum(['active', 'suspended', 'disabled']),
  created_at: z.string(),
})

const complaintFields =
  'id, complaint_number, citizen_id, category_id, ward_id, title, description, latitude, longitude, location_accuracy_m, address, priority, status, rejection_reason, ward_match_method, ward_verified, ai_suggested_category, ai_confidence, ai_waste_tags, duplicate_of_complaint_id, qr_bin_id, source_channel, incident_at, under_review_at, verified_at, assigned_at, started_at, resolved_at, reopened_at, due_at, created_at, updated_at'

function assertQuerySucceeded(error: { message: string } | null): void {
  if (error) throw error
}

function readExactCount(count: number | null, label: string): number {
  if (count === null) throw new Error(`The ${label} count was not returned by Supabase.`)
  return count
}

function escapeSearchTerm(search: string): string {
  return search
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_')
}

export async function getCitizenDashboardSummary(
  userId: string,
): Promise<DashboardSummary> {
  const client = getSupabaseClient()
  const [total, pending, inProgress, resolved, unread, recent] = await Promise.all([
    client
      .from('complaints')
      .select('id', { count: 'exact', head: true })
      .eq('citizen_id', userId),
    client
      .from('complaints')
      .select('id', { count: 'exact', head: true })
      .eq('citizen_id', userId)
      .in('status', ['submitted', 'verified', 'assigned']),
    client
      .from('complaints')
      .select('id', { count: 'exact', head: true })
      .eq('citizen_id', userId)
      .eq('status', 'in_progress'),
    client
      .from('complaints')
      .select('id', { count: 'exact', head: true })
      .eq('citizen_id', userId)
      .eq('status', 'resolved'),
    client
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false),
    client
      .from('complaints')
      .select(complaintFields)
      .eq('citizen_id', userId)
      .order('created_at', { ascending: false })
      .limit(5),
  ])

  for (const result of [total, pending, inProgress, resolved, unread]) {
    assertQuerySucceeded(result.error)
  }
  assertQuerySucceeded(recent.error)

  return {
    total: readExactCount(total.count, 'total complaint'),
    pending: readExactCount(pending.count, 'pending complaint'),
    inProgress: readExactCount(inProgress.count, 'in-progress complaint'),
    resolved: readExactCount(resolved.count, 'resolved complaint'),
    unreadNotifications: readExactCount(unread.count, 'unread notification'),
    recentComplaints: z.array(complaintSchema).parse(recent.data),
  }
}

export async function listCitizenComplaints(
  userId: string,
  options: {
    search: string
    status: ComplaintStatus | 'all'
    categoryId?: string
    priority?: 'low' | 'normal' | 'high' | 'urgent' | 'all'
    dateFrom?: string
    dateTo?: string
    offset: number
    limit: number
  },
): Promise<ComplaintListResult> {
  let query = getSupabaseClient()
    .from('complaints')
    .select(complaintFields, { count: 'exact' })
    .eq('citizen_id', userId)

  const search = options.search.trim()
  if (search) {
    const pattern = `"%${escapeSearchTerm(search)}%"`
    query = query.or(
      `complaint_number.ilike.${pattern},title.ilike.${pattern},address.ilike.${pattern}`,
    )
  }
  if (options.status !== 'all') query = query.eq('status', options.status)
  if (options.categoryId) query = query.eq('category_id', options.categoryId)
  if (options.priority && options.priority !== 'all') {
    query = query.eq('priority', options.priority)
  }
  if (options.dateFrom) query = query.gte('created_at', `${options.dateFrom}T00:00:00Z`)
  if (options.dateTo) query = query.lte('created_at', `${options.dateTo}T23:59:59Z`)

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(options.offset, options.offset + options.limit - 1)

  assertQuerySucceeded(error)
  return {
    complaints: z.array(complaintSchema).parse(data),
    total: readExactCount(count, 'complaint search'),
  }
}

export async function getActiveWasteCategories(): Promise<WasteCategory[]> {
  const { data, error } = await getSupabaseClient()
    .from('waste_categories')
    .select('id, name, description')
    .eq('active', true)
    .order('name', { ascending: true })

  assertQuerySucceeded(error)
  return z.array(categorySchema).parse(data)
}

export async function listPublicWards(): Promise<WardRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('wards')
    .select(
      'id, ward_number, ward_name, ward_code, description, boundary_geojson, center_lat, center_lng, radius_meters, area_sq_km, population_estimate, is_active, deactivated_at',
    )
    .eq('is_active', true)
    .order('ward_number', { ascending: true })

  assertQuerySucceeded(error)
  return z.array(fullWardSchema).parse(data)
}

export async function listPublicSmartBins(): Promise<SmartBinRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('smart_bins')
    .select(
      'id, bin_code, ward_id, location_name, latitude, longitude, bin_type, capacity_liters, fill_level_percent, battery_percent, sensor_status, last_telemetry_at, is_active',
    )
    .eq('is_active', true)
    .order('bin_code', { ascending: true })

  assertQuerySucceeded(error)
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        bin_code: z.string(),
        ward_id: z.string().uuid(),
        location_name: z.string(),
        latitude: z.number().nullable(),
        longitude: z.number().nullable(),
        bin_type: z.enum([
          'organic',
          'recyclable',
          'plastic',
          'hazardous',
          'mixed',
          'e_waste',
        ]),
        capacity_liters: z.number().int(),
        fill_level_percent: z.coerce.number().nullable(),
        battery_percent: z.coerce.number().nullable(),
        sensor_status: z.enum(['unconfigured', 'online', 'offline', 'maintenance']),
        last_telemetry_at: z.string().nullable(),
        is_active: z.boolean(),
      }),
    )
    .parse(data ?? [])
}

export async function reopenCitizenComplaint(
  complaintId: string,
  reason: string,
): Promise<void> {
  const parsed = z
    .object({
      complaintId: z.string().uuid(),
      reason: z.string().trim().min(3, 'Enter a clear reason for reopening.').max(1000),
    })
    .parse({ complaintId, reason })
  const { error } = await getSupabaseClient().rpc('pwm_reopen_complaint', {
    target_complaint_id: parsed.complaintId,
    reopen_reason: parsed.reason,
  })
  assertQuerySucceeded(error)
}

export async function getCitizenWard(wardId: string): Promise<WardRecord> {
  const { data, error } = await getSupabaseClient()
    .from('wards')
    .select(
      'id, ward_number, ward_name, ward_code, description, boundary_geojson, center_lat, center_lng, radius_meters, area_sq_km, population_estimate, is_active, deactivated_at',
    )
    .eq('id', wardId)
    .maybeSingle()

  assertQuerySucceeded(error)
  if (!data)
    throw new Error('Your registered ward could not be found. Contact an administrator.')
  return fullWardSchema.parse(data)
}

export async function setCitizenResidentialWard(
  wardId: string,
  gps?: { latitude: number; longitude: number; accuracyMeters?: number | null },
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('pwm_citizen_set_ward', {
    target_ward_id: z.string().uuid().parse(wardId),
    gps_lat: gps?.latitude ?? null,
    gps_lng: gps?.longitude ?? null,
    gps_accuracy_m: gps?.accuracyMeters ?? null,
  })
  assertQuerySucceeded(error)
}

export async function detectWardFromCoordinates(
  latitude: number,
  longitude: number,
): Promise<{
  ward_id: string
  ward_number: number
  ward_name: string
  match_method: string
} | null> {
  const { data, error } = await getSupabaseClient().rpc(
    'pwm_detect_ward_from_coordinates',
    {
      lat: latitude,
      lng: longitude,
    },
  )
  assertQuerySucceeded(error)
  if (!Array.isArray(data) || data.length === 0) return null
  return z
    .object({
      ward_id: z.string().uuid(),
      ward_number: z.number().int(),
      ward_name: z.string(),
      match_method: z.string(),
    })
    .parse(data[0])
}

export async function checkDuplicateComplaints(input: {
  latitude: number
  longitude: number
  wardId?: string | null
  categoryId?: string | null
  title?: string | null
  description?: string | null
  incidentAt?: string | null
}): Promise<DuplicateComplaintCandidate[]> {
  const { data, error } = await getSupabaseClient().rpc(
    'pwm_check_duplicate_complaints',
    {
      target_lat: input.latitude,
      target_lng: input.longitude,
      target_ward_id: input.wardId || null,
      target_category_id: input.categoryId || null,
      target_title: input.title || null,
      target_description: input.description || null,
      target_incident_at: input.incidentAt || null,
    },
  )
  assertQuerySucceeded(error)
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        complaint_number: z.string(),
        title: z.string(),
        status: z.enum(complaintStatuses),
        category_name: z.string(),
        distance_meters: z.number().int(),
        description: z.string().optional(),
        similarity_score: z.number().optional(),
        image_similarity_available: z.boolean().optional(),
        created_at: z.string(),
      }),
    )
    .parse(data ?? [])
}

export async function lookupQrBin(codeOrToken: string): Promise<SmartBinRecord | null> {
  const { data, error } = await getSupabaseClient().rpc('pwm_lookup_qr_bin', {
    target_code: codeOrToken.trim(),
  })
  assertQuerySucceeded(error)
  if (!Array.isArray(data) || data.length === 0) return null
  const row = z
    .object({
      id: z.string().uuid(),
      bin_code: z.string(),
      ward_id: z.string().uuid(),
      ward_number: z.number().int(),
      ward_name: z.string(),
      location_name: z.string(),
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
      bin_type: z.enum([
        'organic',
        'recyclable',
        'plastic',
        'hazardous',
        'mixed',
        'e_waste',
      ]),
      fill_level_percent: z.coerce.number().nullable(),
      sensor_status: z.enum(['unconfigured', 'online', 'offline', 'maintenance']),
    })
    .parse(data[0])
  return {
    ...row,
    capacity_liters: 240,
    battery_percent: null,
    last_telemetry_at: null,
    is_active: true,
  }
}

export async function listCollectionSchedules(): Promise<CollectionSchedule[]> {
  const client = getSupabaseClient()
  const today = format(new Date(), 'yyyy-MM-dd')
  const [schedules, categories, wards] = await Promise.all([
    client
      .from('collection_schedules')
      .select(
        'id, ward_id, category_id, scheduled_date, scheduled_time, vehicle_number, route_notes, collection_area, task_deadline, latitude, longitude',
      )
      .eq('schedule_status', 'scheduled')
      .gte('scheduled_date', today)
      .order('scheduled_date', { ascending: true })
      .order('scheduled_time', { ascending: true })
      .limit(200),
    client.from('waste_categories').select('id, name').eq('active', true),
    client.from('wards').select('id, ward_number, ward_name'),
  ])

  assertQuerySucceeded(schedules.error)
  assertQuerySucceeded(categories.error)
  assertQuerySucceeded(wards.error)

  const scheduleRows = z.array(scheduleSchema).parse(schedules.data)
  const categoryRows = z
    .array(categorySchema.pick({ id: true, name: true }))
    .parse(categories.data)
  const wardRows = z
    .array(fullWardSchema.pick({ id: true, ward_number: true, ward_name: true }))
    .parse(wards.data)
  const categoryById = new Map(
    categoryRows.map((category) => [category.id, category.name]),
  )
  const wardById = new Map(wardRows.map((ward) => [ward.id, ward]))

  return scheduleRows.flatMap((schedule) => {
    const ward = wardById.get(schedule.ward_id)
    if (!ward) return []
    return [
      {
        id: schedule.id,
        wardId: ward.id,
        wardNumber: ward.ward_number,
        wardName: ward.ward_name,
        categoryId: schedule.category_id,
        categoryName:
          categoryById.get(schedule.category_id) ?? 'Category no longer available',
        scheduledDate: schedule.scheduled_date,
        scheduledTime: schedule.scheduled_time,
        vehicleNumber: schedule.vehicle_number,
        routeNotes: schedule.route_notes,
        collectionArea: schedule.collection_area,
        taskDeadline: schedule.task_deadline,
        latitude: schedule.latitude,
        longitude: schedule.longitude,
      },
    ]
  })
}

export async function createCitizenComplaint(input: {
  citizenId: string
  categoryId: string
  wardId: string
  title: string
  description: string
  address: string
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  incidentAt?: string
  latitude: number | null
  longitude: number | null
  locationAccuracyM?: number | null
  wardMatchMethod?: WardMatchMethod
  aiSuggestedCategory?: string | null
  aiConfidence?: number | null
  aiWasteTags?: string[] | null
  duplicateOfComplaintId?: string | null
  qrBinId?: string | null
  sourceChannel?: 'web' | 'qr' | 'pwa' | 'mobile'
  images: File[]
}): Promise<{ complaint: ComplaintRecord; imageWarnings: string[] }> {
  if (input.images.length > MAX_EVIDENCE_IMAGES) {
    throw new Error(`Choose no more than ${MAX_EVIDENCE_IMAGES} images.`)
  }
  if (
    input.images.some(
      (file) =>
        file.size > MAX_EVIDENCE_IMAGE_BYTES || !allowedEvidenceMimeTypes.has(file.type),
    )
  ) {
    throw new Error('Choose supported image files no larger than 10 MiB each.')
  }

  const client = getSupabaseClient()
  const { data, error } = await client
    .from('complaints')
    .insert({
      citizen_id: input.citizenId,
      category_id: input.categoryId,
      ward_id: input.wardId,
      title: input.title,
      description: input.description,
      address: input.address,
      priority: input.priority ?? 'normal',
      incident_at: input.incidentAt
        ? new Date(input.incidentAt).toISOString()
        : new Date().toISOString(),
      latitude: input.latitude,
      longitude: input.longitude,
      location_accuracy_m: input.locationAccuracyM ?? null,
      ward_match_method: input.wardMatchMethod ?? 'profile_default',
      ai_suggested_category: input.aiSuggestedCategory ?? null,
      ai_confidence: input.aiConfidence ?? null,
      ai_waste_tags: input.aiWasteTags ?? null,
      duplicate_of_complaint_id: input.duplicateOfComplaintId ?? null,
      qr_bin_id: input.qrBinId ?? null,
      source_channel: input.sourceChannel ?? 'web',
    })
    .select(complaintFields)
    .single()

  assertQuerySucceeded(error)
  const complaint = complaintSchema.parse(data)
  const uploadedPaths: string[] = []
  const imageWarnings: string[] = []

  for (const [index, file] of input.images.entries()) {
    const safeFileName = file.name
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 100)
    const path = `citizens/${input.citizenId}/${complaint.id}/${crypto.randomUUID()}-${safeFileName || `image-${index + 1}`}`
    try {
      const { error: uploadError } = await client.storage
        .from(COMPLAINT_IMAGES_BUCKET)
        .upload(path, file, {
          cacheControl: '3600',
          contentType: file.type,
          upsert: false,
        })
      if (uploadError) throw uploadError
      uploadedPaths.push(path)
    } catch {
      imageWarnings.push(`Image ${index + 1} could not be uploaded.`)
    }
  }

  if (uploadedPaths.length) {
    try {
      const { error: imageInsertError } = await client.from('complaint_images').insert(
        uploadedPaths.map((storage_path) => ({
          complaint_id: complaint.id,
          storage_path,
        })),
      )
      if (imageInsertError) {
        imageWarnings.push('Uploaded images could not be linked to the complaint.')
      }
    } catch {
      imageWarnings.push('Uploaded images could not be linked to the complaint.')
    }
  }

  return { complaint, imageWarnings }
}

export async function getCitizenComplaintDetail(
  userId: string,
  complaintId: string,
): Promise<ComplaintDetail | null> {
  const client = getSupabaseClient()
  const { data: complaintData, error: complaintError } = await client
    .from('complaints')
    .select(complaintFields)
    .eq('id', complaintId)
    .eq('citizen_id', userId)
    .maybeSingle()

  assertQuerySucceeded(complaintError)
  if (!complaintData) return null
  const complaint = complaintSchema.parse(complaintData)

  const [
    historyResult,
    imagesResult,
    feedbackResult,
    recordsResult,
    categoryResult,
    wardResult,
  ] = await Promise.all([
    client
      .from('complaint_status_history')
      .select('id, old_status, new_status, change_reason, changed_at')
      .eq('complaint_id', complaint.id)
      .order('changed_at', { ascending: true }),
    client
      .from('complaint_images')
      .select('id, storage_path, created_at')
      .eq('complaint_id', complaint.id)
      .order('created_at', { ascending: true }),
    client
      .from('feedback')
      .select('complaint_id, rating, comments, created_at')
      .eq('complaint_id', complaint.id)
      .eq('citizen_id', userId)
      .maybeSingle(),
    client.rpc('pwm_get_citizen_collection_records', {
      target_complaint_id: complaint.id,
    }),
    client
      .from('waste_categories')
      .select('id, name')
      .eq('id', complaint.category_id)
      .maybeSingle(),
    client
      .from('wards')
      .select('id, ward_number, ward_name')
      .eq('id', complaint.ward_id)
      .maybeSingle(),
  ])

  for (const result of [
    historyResult,
    imagesResult,
    feedbackResult,
    recordsResult,
    categoryResult,
    wardResult,
  ]) {
    assertQuerySucceeded(result.error)
  }

  const timeline = z.array(historySchema).parse(historyResult.data)
  const complaintImages = z.array(complaintImageSchema).parse(imagesResult.data)
  const feedback = feedbackResult.data ? feedbackSchema.parse(feedbackResult.data) : null
  const collectionRecords = z.array(collectionRecordSchema).parse(recordsResult.data)
  const category = categoryResult.data
    ? categorySchema.pick({ id: true, name: true }).parse(categoryResult.data)
    : null
  const ward = wardResult.data
    ? fullWardSchema
        .pick({ id: true, ward_number: true, ward_name: true })
        .parse(wardResult.data)
    : null
  const evidencePaths = [
    ...complaintImages.map((image) => image.storage_path),
    ...collectionRecords.flatMap((record) =>
      [record.before_image_path, record.after_image_path].filter(
        (path): path is string => path !== null,
      ),
    ),
  ]
  const signedEvidence = await Promise.all(
    [...new Set(evidencePaths)].map(async (path) => {
      try {
        for (const bucket of [COMPLAINT_IMAGES_BUCKET, COMPLAINT_EVIDENCE_BUCKET]) {
          const { data, error } = await client.storage
            .from(bucket)
            .createSignedUrl(path, 1800)
          if (!error) return { path, url: data.signedUrl }
        }
        return { path, url: null }
      } catch {
        return { path, url: null }
      }
    }),
  )
  const signedUrlByPath = new Map(signedEvidence.map((item) => [item.path, item.url]))
  const imageWarnings = signedEvidence.filter((item) => item.url === null).length

  return {
    complaint,
    categoryName: category?.name ?? 'Category no longer available',
    wardNumber: ward?.ward_number ?? 0,
    wardName: ward?.ward_name ?? 'Ward no longer available',
    images: complaintImages.map((image) => ({
      id: image.id,
      created_at: image.created_at,
      url: signedUrlByPath.get(image.storage_path) ?? null,
    })),
    timeline,
    collectionRecords: collectionRecords.map((record) => ({
      ...record,
      beforeUrl: record.before_image_path
        ? (signedUrlByPath.get(record.before_image_path) ?? null)
        : null,
      afterUrl: record.after_image_path
        ? (signedUrlByPath.get(record.after_image_path) ?? null)
        : null,
    })),
    feedback,
    evidenceWarnings: imageWarnings,
  }
}

export async function listCitizenFeedback(userId: string): Promise<FeedbackRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('feedback')
    .select('complaint_id, rating, comments, created_at')
    .eq('citizen_id', userId)
    .order('created_at', { ascending: false })

  assertQuerySucceeded(error)
  return z.array(feedbackSchema).parse(data)
}

export async function submitCitizenFeedback(input: {
  userId: string
  complaintId: string
  rating: number
  comments: string
}): Promise<FeedbackRecord> {
  const { data, error } = await getSupabaseClient()
    .from('feedback')
    .insert({
      complaint_id: input.complaintId,
      citizen_id: input.userId,
      rating: input.rating,
      comments: input.comments || null,
    })
    .select('complaint_id, rating, comments, created_at')
    .single()

  assertQuerySucceeded(error)
  return feedbackSchema.parse(data)
}

export async function listCitizenNotifications(
  userId: string,
): Promise<CitizenNotification[]> {
  const { data, error } = await getSupabaseClient()
    .from('notifications')
    .select('id, title, message, notification_type, is_read, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(200)

  assertQuerySucceeded(error)
  return z.array(notificationSchema).parse(data)
}

export async function getCitizenWardStatistics(): Promise<CitizenWardStatistics | null> {
  const { data, error } = await getSupabaseClient().rpc('pwm_get_citizen_ward_statistics')
  assertQuerySucceeded(error)
  const rows = z
    .array(
      z.object({
        ward_number: z.coerce.number().int(),
        ward_name: z.string(),
        complaints_30d: z.coerce.number().int(),
        resolved_30d: z.coerce.number().int(),
        collected_kg: z.coerce.number(),
        cleanliness_score: z.coerce.number().nullable(),
      }),
    )
    .parse(data ?? [])
  const row = rows[0]
  return row
    ? {
        wardNumber: row.ward_number,
        wardName: row.ward_name,
        complaints30d: row.complaints_30d,
        resolved30d: row.resolved_30d,
        collectedKg: row.collected_kg,
        cleanlinessScore: row.cleanliness_score,
      }
    : null
}

export async function getNotificationPreferences(
  userId: string,
): Promise<NotificationPreferences> {
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('notification_preferences')
    .select(
      'user_id, complaint_updates, task_assignments, schedule_updates, system_alerts',
    )
    .eq('user_id', userId)
    .maybeSingle()
  assertQuerySucceeded(error)
  if (data) return notificationPreferencesSchema.parse(data)
  const defaults: NotificationPreferences = {
    user_id: userId,
    complaint_updates: true,
    task_assignments: true,
    schedule_updates: true,
    system_alerts: true,
  }
  const { data: created, error: createError } = await client
    .from('notification_preferences')
    .upsert(defaults, { onConflict: 'user_id' })
    .select(
      'user_id, complaint_updates, task_assignments, schedule_updates, system_alerts',
    )
    .single()
  assertQuerySucceeded(createError)
  return notificationPreferencesSchema.parse(created)
}

export async function updateNotificationPreferences(
  preferences: NotificationPreferences,
): Promise<NotificationPreferences> {
  const parsed = notificationPreferencesSchema.parse(preferences)
  const { data, error } = await getSupabaseClient()
    .from('notification_preferences')
    .upsert(parsed, { onConflict: 'user_id' })
    .select(
      'user_id, complaint_updates, task_assignments, schedule_updates, system_alerts',
    )
    .single()
  assertQuerySucceeded(error)
  return notificationPreferencesSchema.parse(data)
}

export async function markCitizenNotificationRead(
  userId: string,
  notificationId: string,
): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()

  assertQuerySucceeded(error)
  if (!data) throw new Error('That notification is no longer available to your account.')
}

export async function markAllCitizenNotificationsRead(userId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false)
  assertQuerySucceeded(error)
}

export function subscribeToUserNotifications(
  userId: string,
  onChange: () => void,
): () => void {
  const channel = getSupabaseClient()
    .channel(`user-notifications:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      onChange,
    )
    .subscribe()
  return () => {
    void getSupabaseClient().removeChannel(channel)
  }
}

export function subscribeToAuthorizedTable(
  channelName: string,
  table:
    | 'complaints'
    | 'collection_tasks'
    | 'notifications'
    | 'worker_locations'
    | 'smart_bins',
  onChange: () => void,
  filter?: string,
): () => void {
  const channel = getSupabaseClient().channel(channelName)
  if (filter) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter },
      onChange,
    )
  } else {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange)
  }
  channel.subscribe()
  return () => {
    void getSupabaseClient().removeChannel(channel)
  }
}

export async function uploadCitizenAvatar(userId: string, file: File): Promise<string> {
  avatarFileSchema.parse(file)
  const validUserId = z.string().uuid().parse(userId)
  const safeName = file.name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 80)
  const path = `users/${validUserId}/${crypto.randomUUID()}-${safeName || 'avatar'}`
  const client = getSupabaseClient()

  const { error: uploadError } = await client.storage
    .from(PROFILE_AVATARS_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false })
  assertQuerySucceeded(uploadError)

  const { error: profileError } = await client
    .from('profiles')
    .update({ avatar_path: path })
    .eq('id', validUserId)
  assertQuerySucceeded(profileError)

  return path
}

export async function getCitizenAvatarSignedUrl(
  avatarPath: string | null | undefined,
): Promise<string | null> {
  if (!avatarPath) return null
  const { data, error } = await getSupabaseClient()
    .storage.from(PROFILE_AVATARS_BUCKET)
    .createSignedUrl(avatarPath, 1800)
  if (error) return null
  return data.signedUrl
}

export async function updateCitizenProfile(input: {
  userId: string
  fullName: string
  phone: string
  address: string
}): Promise<UserProfile> {
  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .update({
      full_name: input.fullName,
      phone: input.phone,
      address: input.address,
    })
    .eq('id', input.userId)
    .select(
      'id, full_name, email, phone, address, ward_id, avatar_path, home_latitude, home_longitude, home_accuracy_m, ward_verified, role, account_status, created_at',
    )
    .maybeSingle()

  assertQuerySucceeded(error)
  if (!data) throw new Error('Your profile was not updated. Refresh and try again.')
  return profileSchema.parse(data)
}

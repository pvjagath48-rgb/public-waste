import { z } from 'zod'
import {
  COMPLAINT_EVIDENCE_BUCKET,
  COMPLAINT_IMAGES_BUCKET,
  MAX_EVIDENCE_IMAGE_BYTES,
} from './citizenService.ts'
import { getSupabaseClient } from '../lib/supabase.ts'
import { invokeBackendFunction } from './backendFunctions.ts'

export const workflowStatuses = [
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

export type WorkflowStatus = (typeof workflowStatuses)[number]
export type ComplaintPriority = 'low' | 'normal' | 'high' | 'urgent'

export interface AdminComplaintFilters {
  search: string
  status: WorkflowStatus | 'all'
  categoryId: string
  wardId: string
  priority: ComplaintPriority | 'all'
  dateFrom: string
  dateTo: string
  offset: number
  limit: number
}

export interface AdminComplaintRow {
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
  priority: ComplaintPriority
  status: WorkflowStatus
  rejection_reason: string | null
  ward_match_method: string
  ward_verified: boolean
  ai_suggested_category: string | null
  ai_confidence: number | null
  duplicate_of_complaint_id: string | null
  qr_bin_id: string | null
  incident_at: string | null
  under_review_at: string | null
  verified_at: string | null
  assigned_at: string | null
  started_at: string | null
  resolved_at: string | null
  reopened_at: string | null
  due_at: string | null
  created_at: string
  updated_at: string
  citizen_name: string
  citizen_email: string
  category_name: string
  ward_number: number
  ward_name: string
}

export interface AdminLookups {
  categories: Array<{ id: string; name: string }>
  wards: Array<{ id: string; ward_number: number; ward_name: string }>
  workers: Array<{
    id: string
    employee_number: string
    full_name: string
    ward_id: string | null
    availability_status: 'available' | 'unavailable' | 'on_leave'
  }>
}

export interface WorkflowHistoryEntry {
  id: string
  old_status: WorkflowStatus | null
  new_status: WorkflowStatus
  changed_at: string
  change_reason: string | null
  actor_name: string
}

export interface AssignmentHistoryEntry {
  id: string
  task_id: string
  action: 'assigned' | 'started' | 'completed' | 'cancelled'
  changed_at: string
  change_reason: string | null
  actor_name: string
  worker_name: string
  employee_number: string
}

export interface EvidenceImage {
  id: string
  storage_path: string
  created_at: string
  url: string | null
}

export interface CollectionEvidence {
  id: string
  task_id: string
  waste_quantity: number
  quantity_unit: 'kg' | 'tonne' | 'bag' | 'm3'
  collection_remarks: string | null
  before_image_path: string | null
  after_image_path: string | null
  before_url: string | null
  after_url: string | null
  created_at: string
}

export interface AdminComplaintDetail {
  complaint: AdminComplaintRow
  citizenPhone: string | null
  statusHistory: WorkflowHistoryEntry[]
  assignmentHistory: AssignmentHistoryEntry[]
  images: EvidenceImage[]
  collectionEvidence: CollectionEvidence[]
  evidenceWarnings: number
}

export interface WorkerTaskRow {
  id: string
  complaint_id: string
  task_status: 'assigned' | 'in_progress' | 'completed' | 'cancelled'
  assigned_at: string
  started_at: string | null
  completed_at: string | null
  due_at: string | null
  complaint_number: string
  complaint_title: string
  priority: ComplaintPriority
  complaint_status: WorkflowStatus
  category_name: string
  ward_id: string
  ward_number: number
  ward_name: string
  address: string | null
  latitude: number | null
  longitude: number | null
  location_accuracy_m: number | null
  created_at: string
}

export interface WorkerTaskDetail {
  task: WorkerTaskRow
  description: string
  latitude: number | null
  longitude: number | null
  locationAccuracyM: number | null
  statusHistory: WorkflowHistoryEntry[]
  assignmentHistory: AssignmentHistoryEntry[]
  images: EvidenceImage[]
  collectionEvidence: CollectionEvidence[]
  evidenceWarnings: number
}

export interface WorkerSelfInfo {
  workerId: string
  employeeNumber: string
  availabilityStatus: 'available' | 'unavailable' | 'on_leave'
  wardId: string | null
  wardNumber: number | null
  wardName: string | null
  wardCode: string | null
  wardDescription: string | null
  isSharingEnabled: boolean
  latitude: number | null
  longitude: number | null
  accuracyMeters: number | null
  lastUpdatedAt: string | null
  assignedTaskCount: number
  completedTaskCount: number
  totalTaskCount: number
}

export interface WorkerScheduleRow {
  id: string
  wardId: string
  wardNumber: number
  wardName: string
  categoryName: string
  scheduledDate: string
  scheduledTime: string
  status: 'scheduled' | 'completed' | 'cancelled'
  vehicleNumber: string | null
  routeNotes: string | null
  collectionArea: string | null
  taskDeadline: string | null
  latitude: number | null
  longitude: number | null
}

interface WorkerCompletionInput {
  taskId: string
  quantity: number
  unit: 'kg' | 'tonne' | 'bag' | 'm3'
  remarks: string
  beforeImage: File | null
  afterImage: File
}

const uuidSchema = z.string().uuid()
const prioritySchema = z.enum(['low', 'normal', 'high', 'urgent'])
const workflowStatusSchema = z.enum(workflowStatuses)
const complaintSchema = z.object({
  id: uuidSchema,
  complaint_number: z.string(),
  citizen_id: uuidSchema,
  category_id: uuidSchema,
  ward_id: uuidSchema,
  title: z.string(),
  description: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  location_accuracy_m: z.number().nullable().optional().default(null),
  address: z.string().nullable(),
  priority: prioritySchema,
  status: workflowStatusSchema,
  rejection_reason: z.string().nullable(),
  ward_match_method: z.string().optional().default('profile_default'),
  ward_verified: z.boolean().optional().default(false),
  ai_suggested_category: z.string().nullable().optional().default(null),
  ai_confidence: z.coerce.number().nullable().optional().default(null),
  duplicate_of_complaint_id: uuidSchema.nullable().optional().default(null),
  qr_bin_id: uuidSchema.nullable().optional().default(null),
  incident_at: z.string().nullable().optional().default(null),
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
const categorySchema = z.object({ id: uuidSchema, name: z.string() })
const wardSchema = z.object({
  id: uuidSchema,
  ward_number: z.number().int().positive(),
  ward_name: z.string(),
  ward_code: z.string().nullable().optional().default(null),
  description: z.string().nullable().optional().default(null),
})
const workerSchema = z.object({
  id: uuidSchema,
  profile_id: uuidSchema,
  employee_number: z.string(),
  ward_id: uuidSchema.nullable().optional().default(null),
  availability_status: z.enum(['available', 'unavailable', 'on_leave']),
})
const profileSchema = z.object({
  id: uuidSchema,
  full_name: z.string().nullable(),
  email: z.string().email(),
  phone: z.string().nullable().optional(),
})
const taskSchema = z.object({
  id: uuidSchema,
  complaint_id: uuidSchema,
  worker_id: uuidSchema,
  task_status: z.enum(['assigned', 'in_progress', 'completed', 'cancelled']),
  assigned_at: z.string(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  due_at: z.string().nullable().optional().default(null),
})
const historySchema = z.object({
  id: uuidSchema,
  old_status: workflowStatusSchema.nullable(),
  new_status: workflowStatusSchema,
  changed_by: uuidSchema.nullable(),
  change_reason: z.string().nullable(),
  changed_at: z.string(),
})
const assignmentHistorySchema = z.object({
  id: uuidSchema,
  task_id: uuidSchema,
  worker_id: uuidSchema,
  actor_id: uuidSchema.nullable(),
  action: z.enum(['assigned', 'started', 'completed', 'cancelled']),
  change_reason: z.string().nullable(),
  changed_at: z.string(),
})
const imageSchema = z.object({
  id: uuidSchema,
  storage_path: z.string(),
  created_at: z.string(),
})
const recordSchema = z.object({
  id: uuidSchema,
  task_id: uuidSchema,
  waste_quantity: z.coerce.number().positive(),
  quantity_unit: z.enum(['kg', 'tonne', 'bag', 'm3']),
  collection_remarks: z.string().nullable(),
  before_image_path: z.string().nullable(),
  after_image_path: z.string().nullable(),
  created_at: z.string(),
})

const complaintFields =
  'id, complaint_number, citizen_id, category_id, ward_id, title, description, latitude, longitude, location_accuracy_m, address, priority, status, rejection_reason, ward_match_method, ward_verified, ai_suggested_category, ai_confidence, duplicate_of_complaint_id, qr_bin_id, incident_at, under_review_at, verified_at, assigned_at, started_at, resolved_at, reopened_at, due_at, created_at, updated_at'
const evidenceMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

function assertNoError(error: { message: string } | null): void {
  if (error) throw error
}

function escapeSearchTerm(search: string): string {
  return search
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_')
}

function dateStart(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number.isNaN(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error('Enter a valid start date.')
  }
  return `${value}T00:00:00.000Z`
}

function dateEndExclusive(value: string): string {
  const date = new Date(dateStart(value))
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString()
}

async function loadLookupRows(ids: string[]) {
  const uniqueIds = [...new Set(ids)]
  if (!uniqueIds.length) return { categories: [], wards: [], profiles: [] }

  const client = getSupabaseClient()
  const [categoriesResult, wardsResult, profilesResult] = await Promise.all([
    client.from('waste_categories').select('id, name').in('id', uniqueIds),
    client.from('wards').select('id, ward_number, ward_name').in('id', uniqueIds),
    client.from('profiles').select('id, full_name, email, phone').in('id', uniqueIds),
  ])
  for (const result of [categoriesResult, wardsResult, profilesResult]) {
    assertNoError(result.error)
  }
  return {
    categories: z.array(categorySchema).parse(categoriesResult.data),
    wards: z.array(wardSchema).parse(wardsResult.data),
    profiles: z.array(profileSchema).parse(profilesResult.data),
  }
}

async function signEvidence(path: string | null): Promise<string | null> {
  if (!path) return null
  const { data, error } = await getSupabaseClient()
    .storage.from(COMPLAINT_EVIDENCE_BUCKET)
    .createSignedUrl(path, 10 * 60)
  if (error) return null
  return data.signedUrl
}

async function signComplaintImage(path: string): Promise<string | null> {
  const client = getSupabaseClient()
  for (const bucket of [COMPLAINT_IMAGES_BUCKET, COMPLAINT_EVIDENCE_BUCKET]) {
    const { data, error } = await client.storage
      .from(bucket)
      .createSignedUrl(path, 10 * 60)
    if (!error) return data.signedUrl
  }
  return null
}

async function signImages<T extends { storage_path: string }>(
  images: T[],
): Promise<Array<T & { url: string | null }>> {
  return Promise.all(
    images.map(async (image) => ({
      ...image,
      url: await signComplaintImage(image.storage_path),
    })),
  )
}

async function enrichComplaint(
  complaints: z.infer<typeof complaintSchema>[],
): Promise<AdminComplaintRow[]> {
  if (!complaints.length) return []
  const lookups = await loadLookupRows([
    ...complaints.map((complaint) => complaint.category_id),
    ...complaints.map((complaint) => complaint.ward_id),
    ...complaints.map((complaint) => complaint.citizen_id),
  ])
  const categories = new Map(lookups.categories.map((row) => [row.id, row.name]))
  const wards = new Map(lookups.wards.map((row) => [row.id, row]))
  const profiles = new Map(lookups.profiles.map((row) => [row.id, row]))

  return complaints.map((complaint) => {
    const ward = wards.get(complaint.ward_id)
    const citizen = profiles.get(complaint.citizen_id)
    if (!ward || !citizen) {
      throw new Error('A complaint is missing required ward or citizen profile data.')
    }
    return {
      ...complaint,
      citizen_name: citizen.full_name ?? 'Name not provided',
      citizen_email: citizen.email,
      category_name: categories.get(complaint.category_id) ?? 'Unavailable category',
      ward_number: ward.ward_number,
      ward_name: ward.ward_name,
    }
  })
}

export async function getAdminLookups(): Promise<AdminLookups> {
  const client = getSupabaseClient()
  const [categoriesResult, wardsResult, workersResult] = await Promise.all([
    client
      .from('waste_categories')
      .select('id, name')
      .eq('active', true)
      .order('name', { ascending: true }),
    client.from('wards').select('id, ward_number, ward_name').order('ward_number'),
    client
      .from('workers')
      .select('id, profile_id, employee_number, ward_id, availability_status')
      .order('employee_number'),
  ])
  for (const result of [categoriesResult, wardsResult, workersResult]) {
    assertNoError(result.error)
  }

  const categories = z.array(categorySchema).parse(categoriesResult.data)
  const wards = z.array(wardSchema).parse(wardsResult.data)
  const workers = z.array(workerSchema).parse(workersResult.data)
  const profileIds = workers.map((worker) => worker.profile_id)
  const profilesResult = profileIds.length
    ? await client
        .from('profiles')
        .select('id, full_name, email')
        .in('id', profileIds)
        .eq('role', 'worker')
        .eq('account_status', 'active')
    : { data: [], error: null }
  assertNoError(profilesResult.error)
  const profiles = z.array(profileSchema).parse(profilesResult.data)
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]))
  return {
    categories,
    wards,
    workers: workers
      .filter((worker) => profilesById.has(worker.profile_id))
      .map((worker) => ({
        id: worker.id,
        employee_number: worker.employee_number,
        full_name:
          profilesById.get(worker.profile_id)?.full_name ?? worker.employee_number,
        ward_id: worker.ward_id,
        availability_status: worker.availability_status,
      })),
  }
}

export async function searchAdminWorkerCandidates(
  search: string,
): Promise<Array<{ id: string; full_name: string; email: string }>> {
  const term = z.string().trim().min(2).max(160).parse(search)
  const escapedTerm = escapeSearchTerm(term)
  const client = getSupabaseClient()
  const { data: profilesData, error: profilesError } = await client
    .from('profiles')
    .select('id, full_name, email')
    .in('role', ['citizen', 'worker'])
    .eq('account_status', 'active')
    .or(`full_name.ilike."%${escapedTerm}%",email.ilike."%${escapedTerm}%"`)
    .order('full_name', { ascending: true })
    .limit(50)
  assertNoError(profilesError)
  const profiles = z.array(profileSchema).parse(profilesData)
  if (!profiles.length) return []

  const { data: workersData, error: workersError } = await client
    .from('workers')
    .select('profile_id')
    .in(
      'profile_id',
      profiles.map((profile) => profile.id),
    )
  assertNoError(workersError)
  const provisionedProfiles = new Set(
    z
      .array(z.object({ profile_id: uuidSchema }))
      .parse(workersData)
      .map((row) => row.profile_id),
  )

  return profiles
    .filter((profile) => !provisionedProfiles.has(profile.id))
    .slice(0, 20)
    .map((profile) => ({
      id: profile.id,
      full_name: profile.full_name ?? 'Name not provided',
      email: profile.email,
    }))
}

export async function provisionAdminWorker(
  profileId: string,
  employeeNumber: string,
  wardId?: string | null,
): Promise<void> {
  const parsed = z
    .object({
      profileId: uuidSchema,
      employeeNumber: z.string().trim().min(1).max(64),
      wardId: uuidSchema.nullable().optional(),
    })
    .parse({ profileId, employeeNumber, wardId: wardId || null })
  const { error } = await getSupabaseClient().rpc('pwm_admin_provision_worker', {
    target_profile_id: parsed.profileId,
    target_employee_number: parsed.employeeNumber,
    target_ward_id: parsed.wardId ?? null,
  })
  assertNoError(error)
}

export async function assignWorkerWard(
  workerId: string,
  wardId: string | null,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('pwm_admin_assign_worker_ward', {
    target_worker_id: uuidSchema.parse(workerId),
    target_ward_id: wardId ? uuidSchema.parse(wardId) : null,
  })
  assertNoError(error)
}

export async function verifyComplaintWard(input: {
  complaintId: string
  wardId: string
  note?: string
}): Promise<void> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      wardId: uuidSchema,
      note: z.string().max(1000).optional(),
    })
    .parse(input)
  const { error } = await getSupabaseClient().rpc('pwm_admin_update_complaint_ward', {
    target_complaint_id: parsed.complaintId,
    target_ward_id: parsed.wardId,
    verification_note: parsed.note?.trim() || null,
  })
  assertNoError(error)
}

export async function listAdminComplaints(filters: AdminComplaintFilters): Promise<{
  complaints: AdminComplaintRow[]
  total: number
}> {
  if (filters.dateFrom && filters.dateTo) {
    dateStart(filters.dateFrom)
    dateStart(filters.dateTo)
    if (filters.dateFrom > filters.dateTo) {
      throw new Error('The end date must be on or after the start date.')
    }
  }
  const client = getSupabaseClient()
  let query = client
    .from('complaints')
    .select(complaintFields, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(filters.offset, filters.offset + filters.limit - 1)

  if (filters.status !== 'all') query = query.eq('status', filters.status)
  if (filters.categoryId)
    query = query.eq('category_id', uuidSchema.parse(filters.categoryId))
  if (filters.wardId) query = query.eq('ward_id', uuidSchema.parse(filters.wardId))
  if (filters.priority !== 'all')
    query = query.eq('priority', prioritySchema.parse(filters.priority))
  if (filters.dateFrom) query = query.gte('created_at', dateStart(filters.dateFrom))
  if (filters.dateTo) query = query.lt('created_at', dateEndExclusive(filters.dateTo))
  if (filters.search.trim()) {
    const term = escapeSearchTerm(filters.search.trim())
    query = query.or(
      `complaint_number.ilike."%${term}%",title.ilike."%${term}%",address.ilike."%${term}%"`,
    )
  }

  const { data, error, count } = await query
  assertNoError(error)
  if (count === null) throw new Error('Supabase did not return the complaint count.')
  return {
    complaints: await enrichComplaint(z.array(complaintSchema).parse(data)),
    total: count,
  }
}

export async function getAdminComplaintCounts(): Promise<Record<WorkflowStatus, number>> {
  const client = getSupabaseClient()
  const results = await Promise.all(
    workflowStatuses.map((status) =>
      client
        .from('complaints')
        .select('id', { count: 'exact', head: true })
        .eq('status', status),
    ),
  )
  for (const result of results) assertNoError(result.error)

  const counts = {} as Record<WorkflowStatus, number>
  workflowStatuses.forEach((status, index) => {
    const result = results[index]
    if (!result || result.count === null) {
      throw new Error(`Supabase did not return ${status} count.`)
    }
    counts[status] = result.count
  })
  return counts
}

async function loadHistoryActors(
  ids: Array<string | null>,
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(ids.filter((id): id is string => id !== null))]
  if (!uniqueIds.length) return new Map()
  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .select('id, full_name, email')
    .in('id', uniqueIds)
  assertNoError(error)
  const profiles = z.array(profileSchema).parse(data)
  return new Map(
    profiles.map((profile) => [profile.id, profile.full_name ?? profile.email]),
  )
}

async function loadAdminDetail(
  complaint: z.infer<typeof complaintSchema>,
): Promise<AdminComplaintDetail> {
  const client = getSupabaseClient()
  const [lookups, profileResult, imagesResult, historyResult, tasksResult] =
    await Promise.all([
      loadLookupRows([complaint.category_id, complaint.ward_id]),
      client
        .from('profiles')
        .select('id, full_name, email, phone')
        .eq('id', complaint.citizen_id)
        .maybeSingle(),
      client
        .from('complaint_images')
        .select('id, storage_path, created_at')
        .eq('complaint_id', complaint.id)
        .order('created_at', { ascending: true }),
      client
        .from('complaint_status_history')
        .select('id, old_status, new_status, changed_by, change_reason, changed_at')
        .eq('complaint_id', complaint.id)
        .order('changed_at', { ascending: true }),
      client
        .from('collection_tasks')
        .select(
          'id, complaint_id, worker_id, task_status, assigned_at, started_at, completed_at, due_at',
        )
        .eq('complaint_id', complaint.id)
        .order('assigned_at', { ascending: true }),
    ])
  assertNoError(profileResult.error)
  assertNoError(imagesResult.error)
  assertNoError(historyResult.error)
  assertNoError(tasksResult.error)

  const profile = profileSchema
    .extend({ phone: z.string().nullable() })
    .parse(profileResult.data)
  const ward = lookups.wards.find((row) => row.id === complaint.ward_id)
  if (!ward) throw new Error('The complaint ward could not be loaded.')

  const tasks = z.array(taskSchema).parse(tasksResult.data)
  const taskIds = tasks.map((task) => task.id)
  const workerIds = [...new Set(tasks.map((task) => task.worker_id))]
  const [assignmentResult, recordResult, workersResult] = await Promise.all([
    client
      .from('collection_assignment_history')
      .select('id, task_id, worker_id, actor_id, action, change_reason, changed_at')
      .eq('complaint_id', complaint.id)
      .order('changed_at', { ascending: true }),
    taskIds.length
      ? client
          .from('collection_records')
          .select(
            'id, task_id, waste_quantity, quantity_unit, collection_remarks, before_image_path, after_image_path, created_at',
          )
          .in('task_id', taskIds)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    workerIds.length
      ? client
          .from('workers')
          .select('id, profile_id, employee_number, availability_status')
          .in('id', workerIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  assertNoError(assignmentResult.error)
  assertNoError(recordResult.error)
  assertNoError(workersResult.error)

  const assignmentHistory = z.array(assignmentHistorySchema).parse(assignmentResult.data)
  const workers = z.array(workerSchema).parse(workersResult.data)
  const people = await loadHistoryActors([
    ...assignmentHistory.map((event) => event.actor_id),
    ...z
      .array(historySchema)
      .parse(historyResult.data)
      .map((event) => event.changed_by),
    ...workers.map((worker) => worker.profile_id),
  ])
  const workersById = new Map(workers.map((worker) => [worker.id, worker]))
  const workerNames = new Map(
    workers.map((worker) => [
      worker.id,
      {
        name: people.get(worker.profile_id) ?? worker.employee_number,
        number: worker.employee_number,
      },
    ]),
  )
  const statusHistory = z.array(historySchema).parse(historyResult.data)
  const rawImages = z.array(imageSchema).parse(imagesResult.data)
  const images = await signImages(rawImages)
  const records = z.array(recordSchema).parse(recordResult.data)
  const collectionEvidence = await Promise.all(
    records.map(async (record) => ({
      ...record,
      before_url: await signEvidence(record.before_image_path),
      after_url: await signEvidence(record.after_image_path),
    })),
  )

  return {
    complaint: {
      ...complaint,
      citizen_name: profile.full_name ?? 'Name not provided',
      citizen_email: profile.email,
      category_name:
        lookups.categories.find((row) => row.id === complaint.category_id)?.name ??
        'Unavailable category',
      ward_number: ward.ward_number,
      ward_name: ward.ward_name,
    },
    citizenPhone: profile.phone,
    statusHistory: statusHistory.map((event) => ({
      ...event,
      actor_name: event.changed_by
        ? (people.get(event.changed_by) ?? 'Former account')
        : 'System',
    })),
    assignmentHistory: assignmentHistory.map((event) => {
      const worker = workersById.get(event.worker_id)
      const workerName = workerNames.get(event.worker_id)
      return {
        id: event.id,
        task_id: event.task_id,
        action: event.action,
        changed_at: event.changed_at,
        change_reason: event.change_reason,
        actor_name: event.actor_id
          ? (people.get(event.actor_id) ?? 'Former account')
          : 'System',
        worker_name: workerName?.name ?? 'Former worker',
        employee_number: worker?.employee_number ?? 'Unavailable',
      }
    }),
    images,
    collectionEvidence,
    evidenceWarnings:
      images.filter((image) => !image.url).length +
      collectionEvidence.filter(
        (record) =>
          (record.after_image_path && !record.after_url) ||
          (record.before_image_path && !record.before_url),
      ).length,
  }
}

export async function getAdminComplaintDetail(
  complaintId: string,
): Promise<AdminComplaintDetail | null> {
  const id = uuidSchema.parse(complaintId)
  const { data, error } = await getSupabaseClient()
    .from('complaints')
    .select(complaintFields)
    .eq('id', id)
    .maybeSingle()
  assertNoError(error)
  if (!data) return null
  return loadAdminDetail(complaintSchema.parse(data))
}

export async function markComplaintUnderReview(
  complaintId: string,
  reason?: string,
): Promise<void> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      reason: z.string().max(1000).optional(),
    })
    .parse({ complaintId, reason })
  await invokeBackendFunction('update-complaint-status', {
    complaintId: parsed.complaintId,
    status: 'under_review',
    reason: parsed.reason?.trim() ?? '',
  })
}

export async function reviewAdminComplaint(input: {
  complaintId: string
  approve: boolean
  reason: string
}): Promise<void> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      approve: z.boolean(),
      reason: z.string().max(1000),
    })
    .parse(input)
  if (!parsed.approve && !parsed.reason.trim()) {
    throw new Error('A rejection reason is required.')
  }
  await invokeBackendFunction('verify-complaint', {
    complaintId: parsed.complaintId,
    approve: parsed.approve,
    reason: parsed.reason.trim(),
  })
}

export async function assignAdminComplaint(input: {
  complaintId: string
  workerId: string
  reason: string
  dueAt?: string | null
}): Promise<string> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      workerId: uuidSchema,
      reason: z.string().max(1000),
      dueAt: z.string().nullable().optional(),
    })
    .parse(input)
  const data = await invokeBackendFunction<{ taskId: string }>('assign-worker', {
    complaintId: parsed.complaintId,
    workerId: parsed.workerId,
    reason: parsed.reason.trim(),
    dueAt: parsed.dueAt ? new Date(parsed.dueAt).toISOString() : null,
  })
  return uuidSchema.parse(data.taskId)
}

export async function reassignAdminComplaint(input: {
  complaintId: string
  workerId: string
  reason: string
  dueAt?: string | null
}): Promise<string> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      workerId: uuidSchema,
      reason: z.string().trim().min(1, 'Enter a reason for reassignment.').max(1000),
      dueAt: z.string().nullable().optional(),
    })
    .parse(input)
  const data = await invokeBackendFunction<{ taskId: string }>('assign-worker', {
    complaintId: parsed.complaintId,
    workerId: parsed.workerId,
    reason: parsed.reason,
    dueAt: parsed.dueAt ? new Date(parsed.dueAt).toISOString() : null,
    reassign: true,
  })
  return uuidSchema.parse(data.taskId)
}

export async function setAdminComplaintDeadline(input: {
  complaintId: string
  dueAt: string | null
  note?: string
}): Promise<void> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      dueAt: z.string().nullable(),
      note: z.string().max(500).optional(),
    })
    .parse(input)
  const { error } = await getSupabaseClient().rpc('pwm_admin_set_complaint_deadline', {
    target_complaint_id: parsed.complaintId,
    target_due_at: parsed.dueAt ? new Date(parsed.dueAt).toISOString() : null,
    deadline_note: parsed.note?.trim() || null,
  })
  assertNoError(error)
}

export async function reopenComplaintAsAdmin(
  complaintId: string,
  reason: string,
): Promise<void> {
  const parsed = z
    .object({
      complaintId: uuidSchema,
      reason: z
        .string()
        .trim()
        .min(3, 'Enter a reason to reopen this complaint.')
        .max(1000),
    })
    .parse({ complaintId, reason })
  await invokeBackendFunction('update-complaint-status', {
    complaintId: parsed.complaintId,
    status: 'reopened',
    reason: parsed.reason,
  })
}

export async function cancelAdminAssignment(
  taskId: string,
  reason: string,
): Promise<void> {
  const parsed = z
    .object({ taskId: uuidSchema, reason: z.string().trim().min(1).max(1000) })
    .parse({ taskId, reason })
  const { error } = await getSupabaseClient().rpc('pwm_admin_cancel_assignment', {
    target_task_id: parsed.taskId,
    cancellation_reason: parsed.reason,
  })
  assertNoError(error)
}

export async function setAdminComplaintPriority(
  complaintId: string,
  priority: ComplaintPriority,
): Promise<void> {
  const parsed = z
    .object({ complaintId: uuidSchema, priority: prioritySchema })
    .parse({ complaintId, priority })
  const { error } = await getSupabaseClient().rpc('pwm_admin_set_complaint_priority', {
    target_complaint_id: parsed.complaintId,
    target_priority: parsed.priority,
  })
  assertNoError(error)
}

export async function resolveAdminComplaint(
  complaintId: string,
  reason: string,
): Promise<void> {
  const parsed = z
    .object({ complaintId: uuidSchema, reason: z.string().trim().min(1).max(1000) })
    .parse({ complaintId, reason })
  await invokeBackendFunction('update-complaint-status', {
    complaintId: parsed.complaintId,
    status: 'resolved',
    reason: parsed.reason,
  })
}

export async function listWorkerTasks(
  userId: string,
  status: 'all' | 'assigned' | 'in_progress' | 'completed' | 'cancelled',
  offset = 0,
  limit = 20,
): Promise<{ tasks: WorkerTaskRow[]; total: number }> {
  const profileId = uuidSchema.parse(userId)
  const parsedPage = z
    .object({
      offset: z.number().int().min(0),
      limit: z.number().int().min(1).max(100),
    })
    .parse({ offset, limit })
  const client = getSupabaseClient()
  const { data: workerData, error: workerError } = await client
    .from('workers')
    .select('id, profile_id, employee_number, availability_status')
    .eq('profile_id', profileId)
    .maybeSingle()
  assertNoError(workerError)
  if (!workerData) {
    throw new Error('Your worker account is not provisioned. Contact an administrator.')
  }
  const worker = workerSchema.parse(workerData)

  let taskQuery = client
    .from('collection_tasks')
    .select(
      'id, complaint_id, worker_id, task_status, assigned_at, started_at, completed_at, due_at',
      { count: 'exact' },
    )
    .eq('worker_id', worker.id)
    .order('assigned_at', { ascending: false })
    .range(parsedPage.offset, parsedPage.offset + parsedPage.limit - 1)
  if (status !== 'all') taskQuery = taskQuery.eq('task_status', status)
  const { data: taskData, error: taskError, count } = await taskQuery
  assertNoError(taskError)
  if (count === null) throw new Error('Supabase did not return the task count.')
  const tasks = z.array(taskSchema).parse(taskData)
  if (!tasks.length) return { tasks: [], total: count }

  const { data: complaintsData, error: complaintsError } = await client
    .from('complaints')
    .select(complaintFields)
    .in(
      'id',
      tasks.map((task) => task.complaint_id),
    )
  assertNoError(complaintsError)
  const complaints = z.array(complaintSchema).parse(complaintsData)
  const lookup = await loadLookupRows([
    ...complaints.map((complaint) => complaint.category_id),
    ...complaints.map((complaint) => complaint.ward_id),
  ])
  const categories = new Map(lookup.categories.map((row) => [row.id, row.name]))
  const wards = new Map(lookup.wards.map((row) => [row.id, row]))
  const complaintsById = new Map(complaints.map((complaint) => [complaint.id, complaint]))

  return {
    tasks: tasks.map((task) => {
      const complaint = complaintsById.get(task.complaint_id)
      const ward = complaint ? wards.get(complaint.ward_id) : undefined
      if (!complaint || !ward) {
        throw new Error('An assigned task is missing its complaint or ward information.')
      }
      return {
        ...task,
        complaint_number: complaint.complaint_number,
        complaint_title: complaint.title,
        priority: complaint.priority,
        complaint_status: complaint.status,
        category_name: categories.get(complaint.category_id) ?? 'Unavailable category',
        ward_id: complaint.ward_id,
        ward_number: ward.ward_number,
        ward_name: ward.ward_name,
        address: complaint.address,
        latitude: complaint.latitude,
        longitude: complaint.longitude,
        location_accuracy_m: complaint.location_accuracy_m,
        created_at: complaint.created_at,
      }
    }),
    total: count,
  }
}

export async function listWorkerSchedules(
  userId: string,
  scheduledDate: string,
): Promise<WorkerScheduleRow[]> {
  const profileId = uuidSchema.parse(userId)
  const date = z.string().date().parse(scheduledDate)
  const client = getSupabaseClient()
  const { data: workerData, error: workerError } = await client
    .from('workers')
    .select('id')
    .eq('profile_id', profileId)
    .maybeSingle()
  assertNoError(workerError)
  if (!workerData) throw new Error('Your worker account is not provisioned.')

  const { data, error } = await client
    .from('collection_schedules')
    .select(
      'id, ward_id, category_id, scheduled_date, scheduled_time, schedule_status, vehicle_number, route_notes, collection_area, task_deadline, latitude, longitude',
    )
    .eq('assigned_worker_id', workerData.id)
    .eq('scheduled_date', date)
    .order('scheduled_time', { ascending: true })
  assertNoError(error)
  const rows = z
    .array(
      z.object({
        id: uuidSchema,
        ward_id: uuidSchema,
        category_id: uuidSchema,
        scheduled_date: z.string(),
        scheduled_time: z.string(),
        schedule_status: z.enum(['scheduled', 'completed', 'cancelled']),
        vehicle_number: z.string().nullable(),
        route_notes: z.string().nullable(),
        collection_area: z.string().nullable(),
        task_deadline: z.string().nullable(),
        latitude: z.number().nullable(),
        longitude: z.number().nullable(),
      }),
    )
    .parse(data)
  if (!rows.length) return []

  const [wardsResult, categoriesResult] = await Promise.all([
    client
      .from('wards')
      .select('id, ward_number, ward_name')
      .in('id', [...new Set(rows.map((row) => row.ward_id))]),
    client
      .from('waste_categories')
      .select('id, name')
      .in('id', [...new Set(rows.map((row) => row.category_id))]),
  ])
  assertNoError(wardsResult.error)
  assertNoError(categoriesResult.error)
  const wards = new Map(
    z
      .array(z.object({ id: uuidSchema, ward_number: z.number(), ward_name: z.string() }))
      .parse(wardsResult.data)
      .map((row) => [row.id, row]),
  )
  const categories = new Map(
    z
      .array(z.object({ id: uuidSchema, name: z.string() }))
      .parse(categoriesResult.data)
      .map((row) => [row.id, row.name]),
  )
  return rows.map((row) => {
    const ward = wards.get(row.ward_id)
    if (!ward) throw new Error('A schedule is missing its ward information.')
    return {
      id: row.id,
      wardId: row.ward_id,
      wardNumber: ward.ward_number,
      wardName: ward.ward_name,
      categoryName: categories.get(row.category_id) ?? 'Waste collection',
      scheduledDate: row.scheduled_date,
      scheduledTime: row.scheduled_time,
      status: row.schedule_status,
      vehicleNumber: row.vehicle_number,
      routeNotes: row.route_notes,
      collectionArea: row.collection_area,
      taskDeadline: row.task_deadline,
      latitude: row.latitude,
      longitude: row.longitude,
    }
  })
}

export async function getWorkerTaskDetail(
  userId: string,
  taskId: string,
): Promise<WorkerTaskDetail | null> {
  const profileId = uuidSchema.parse(userId)
  const id = uuidSchema.parse(taskId)
  const client = getSupabaseClient()
  const { data: workerData, error: workerError } = await client
    .from('workers')
    .select('id, profile_id, employee_number, availability_status')
    .eq('profile_id', profileId)
    .maybeSingle()
  assertNoError(workerError)
  if (!workerData) {
    throw new Error('Your worker account is not provisioned. Contact an administrator.')
  }
  const worker = workerSchema.parse(workerData)

  const { data: taskData, error: taskError } = await client
    .from('collection_tasks')
    .select(
      'id, complaint_id, worker_id, task_status, assigned_at, started_at, completed_at, due_at',
    )
    .eq('id', id)
    .eq('worker_id', worker.id)
    .maybeSingle()
  assertNoError(taskError)
  if (!taskData) return null
  const task = taskSchema.parse(taskData)

  const [complaintResult, imagesResult, historyResult, assignmentsResult, recordResult] =
    await Promise.all([
      client
        .from('complaints')
        .select(complaintFields)
        .eq('id', task.complaint_id)
        .maybeSingle(),
      client
        .from('complaint_images')
        .select('id, storage_path, created_at')
        .eq('complaint_id', task.complaint_id)
        .order('created_at', { ascending: true }),
      client
        .from('complaint_status_history')
        .select('id, old_status, new_status, changed_by, change_reason, changed_at')
        .eq('complaint_id', task.complaint_id)
        .order('changed_at', { ascending: true }),
      client
        .from('collection_assignment_history')
        .select('id, task_id, worker_id, actor_id, action, change_reason, changed_at')
        .eq('complaint_id', task.complaint_id)
        .order('changed_at', { ascending: true }),
      client
        .from('collection_records')
        .select(
          'id, task_id, waste_quantity, quantity_unit, collection_remarks, before_image_path, after_image_path, created_at',
        )
        .eq('task_id', task.id)
        .maybeSingle(),
    ])
  for (const result of [
    complaintResult,
    imagesResult,
    historyResult,
    assignmentsResult,
    recordResult,
  ]) {
    assertNoError(result.error)
  }
  if (!complaintResult.data) return null
  const complaint = complaintSchema.parse(complaintResult.data)
  const lookup = await loadLookupRows([complaint.category_id, complaint.ward_id])
  const ward = lookup.wards.find((row) => row.id === complaint.ward_id)
  if (!ward) throw new Error('The complaint ward could not be loaded.')

  const statusHistory = z.array(historySchema).parse(historyResult.data)
  const assignmentHistory = z.array(assignmentHistorySchema).parse(assignmentsResult.data)
  const images = await signImages(z.array(imageSchema).parse(imagesResult.data))
  const collectionEvidence = recordResult.data
    ? [
        {
          ...recordSchema.parse(recordResult.data),
          before_url: await signEvidence(recordResult.data.before_image_path),
          after_url: await signEvidence(recordResult.data.after_image_path),
        },
      ]
    : []

  return {
    task: {
      ...task,
      complaint_number: complaint.complaint_number,
      complaint_title: complaint.title,
      priority: complaint.priority,
      complaint_status: complaint.status,
      category_name:
        lookup.categories.find((row) => row.id === complaint.category_id)?.name ??
        'Unavailable category',
      ward_id: complaint.ward_id,
      ward_number: ward.ward_number,
      ward_name: ward.ward_name,
      address: complaint.address,
      latitude: complaint.latitude,
      longitude: complaint.longitude,
      location_accuracy_m: complaint.location_accuracy_m,
      created_at: complaint.created_at,
    },
    description: complaint.description,
    latitude: complaint.latitude,
    longitude: complaint.longitude,
    locationAccuracyM: complaint.location_accuracy_m,
    statusHistory: statusHistory.map((event) => ({
      ...event,
      actor_name: !event.changed_by
        ? 'System'
        : event.changed_by === profileId
          ? 'You'
          : event.new_status === 'submitted'
            ? 'Citizen'
            : 'Administrator',
    })),
    assignmentHistory: assignmentHistory.map((event) => ({
      id: event.id,
      task_id: event.task_id,
      action: event.action,
      changed_at: event.changed_at,
      change_reason: event.change_reason,
      actor_name: !event.actor_id
        ? 'System'
        : event.actor_id === profileId
          ? 'You'
          : 'Administrator',
      worker_name: 'You',
      employee_number: worker.employee_number,
    })),
    images,
    collectionEvidence,
    evidenceWarnings:
      images.filter((image) => !image.url).length +
      collectionEvidence.filter(
        (record) =>
          (record.after_image_path && !record.after_url) ||
          (record.before_image_path && !record.before_url),
      ).length,
  }
}

function validateEvidenceFile(file: File): void {
  if (!evidenceMimeTypes.has(file.type)) {
    throw new Error('Evidence must be a JPEG, PNG, WebP, HEIC, or HEIF image.')
  }
  if (file.size === 0 || file.size > MAX_EVIDENCE_IMAGE_BYTES) {
    throw new Error('Each evidence image must be smaller than 10 MiB.')
  }
}

function evidenceFileName(file: File): string {
  const name = file.name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 100)
  return `${crypto.randomUUID()}-${name || 'evidence'}`
}

async function uploadWorkerEvidence(
  userId: string,
  taskId: string,
  file: File,
): Promise<string> {
  validateEvidenceFile(file)
  const path = `workers/${userId}/${taskId}/${evidenceFileName(file)}`
  const { error } = await getSupabaseClient()
    .storage.from(COMPLAINT_EVIDENCE_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false })
  assertNoError(error)
  return path
}

export async function getWorkerSelfInfo(userId: string): Promise<WorkerSelfInfo> {
  const profileId = uuidSchema.parse(userId)
  const client = getSupabaseClient()
  const { data: workerData, error: workerError } = await client
    .from('workers')
    .select('id, profile_id, employee_number, ward_id, availability_status')
    .eq('profile_id', profileId)
    .maybeSingle()
  assertNoError(workerError)
  if (!workerData) {
    throw new Error('Your worker account is not provisioned. Contact an administrator.')
  }
  const worker = workerSchema.parse(workerData)

  const [wardRes, locationRes, tasksRes] = await Promise.all([
    worker.ward_id
      ? client
          .from('wards')
          .select('id, ward_number, ward_name, ward_code, description')
          .eq('id', worker.ward_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client
      .from('worker_locations')
      .select('is_sharing_enabled, latitude, longitude, accuracy_meters, last_updated_at')
      .eq('worker_id', worker.id)
      .maybeSingle(),
    client.from('collection_tasks').select('task_status').eq('worker_id', worker.id),
  ])
  assertNoError(wardRes.error)
  assertNoError(locationRes.error)
  assertNoError(tasksRes.error)

  const ward = wardRes.data ? wardSchema.parse(wardRes.data) : null
  const loc = locationRes.data
    ? z
        .object({
          is_sharing_enabled: z.boolean(),
          latitude: z.number().nullable(),
          longitude: z.number().nullable(),
          accuracy_meters: z.number().nullable(),
          last_updated_at: z.string().nullable(),
        })
        .parse(locationRes.data)
    : null
  const workerTasks = z
    .array(z.object({ task_status: z.string() }))
    .parse(tasksRes.data ?? [])
  const assignedTaskCount = workerTasks.filter(
    (task) => task.task_status === 'assigned' || task.task_status === 'in_progress',
  ).length
  const completedTaskCount = workerTasks.filter(
    (task) => task.task_status === 'completed',
  ).length

  return {
    workerId: worker.id,
    employeeNumber: worker.employee_number,
    availabilityStatus: worker.availability_status,
    wardId: worker.ward_id,
    wardNumber: ward?.ward_number ?? null,
    wardName: ward?.ward_name ?? null,
    wardCode: ward?.ward_code ?? null,
    wardDescription: ward?.description ?? null,
    isSharingEnabled: loc?.is_sharing_enabled ?? false,
    latitude: loc?.latitude ?? null,
    longitude: loc?.longitude ?? null,
    accuracyMeters: loc?.accuracy_meters ?? null,
    lastUpdatedAt: loc?.last_updated_at ?? null,
    assignedTaskCount,
    completedTaskCount,
    totalTaskCount: workerTasks.length,
  }
}

export async function updateWorkerConsentLocation(input: {
  sharingEnabled: boolean
  latitude?: number | null
  longitude?: number | null
  accuracyMeters?: number | null
  heading?: number | null
  speedMps?: number | null
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('pwm_worker_update_location', {
    sharing_enabled: input.sharingEnabled,
    lat: input.latitude ?? null,
    lng: input.longitude ?? null,
    accuracy_m: input.accuracyMeters ?? null,
    heading_deg: input.heading ?? null,
    speed_val: input.speedMps ?? null,
  })
  assertNoError(error)
}

export async function startWorkerTask(taskId: string): Promise<void> {
  await invokeBackendFunction('start-collection', { taskId: uuidSchema.parse(taskId) })
}

export async function submitWorkerCompletion(
  userId: string,
  input: WorkerCompletionInput,
): Promise<void> {
  const parsed = z
    .object({
      userId: uuidSchema,
      taskId: uuidSchema,
      quantity: z.number().positive().max(1_000_000_000),
      unit: z.enum(['kg', 'tonne', 'bag', 'm3']),
      remarks: z.string().max(2000),
      beforeImage: z.instanceof(File).nullable(),
      afterImage: z.instanceof(File),
    })
    .parse({ userId, ...input })
  validateEvidenceFile(parsed.afterImage)
  if (parsed.beforeImage) validateEvidenceFile(parsed.beforeImage)

  const afterPath = await uploadWorkerEvidence(
    parsed.userId,
    parsed.taskId,
    parsed.afterImage,
  )
  const beforePath = parsed.beforeImage
    ? await uploadWorkerEvidence(parsed.userId, parsed.taskId, parsed.beforeImage)
    : null
  await invokeBackendFunction('complete-collection', {
    taskId: parsed.taskId,
    quantity: parsed.quantity,
    unit: parsed.unit,
    remarks: parsed.remarks,
    beforeImagePath: beforePath,
    afterImagePath: afterPath,
  })
}

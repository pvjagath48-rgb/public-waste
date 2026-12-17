import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase.ts'
import type {
  SmartBinRecord,
  WardBoundaryGeoJson,
  WorkerLiveLocation,
} from '../types/waste.ts'
import { invokeBackendFunction } from './backendFunctions.ts'
import type { ComplaintPriority } from './complaintWorkflowService.ts'

const uuid = z.string().uuid()
const role = z.enum(['citizen', 'worker', 'ward_admin', 'super_admin', 'admin'])
const accountStatus = z.enum(['active', 'suspended', 'disabled'])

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

const profileSchema = z.object({
  id: uuid,
  full_name: z.string().nullable(),
  email: z.string().email(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  ward_id: uuid.nullable(),
  ward_verified: z.boolean().optional().default(false),
  role,
  account_status: accountStatus,
  created_at: z.string(),
})

const wardRowSchema = z.object({
  id: uuid,
  ward_number: z.number().int(),
  ward_name: z.string(),
  ward_code: z.string().nullable().optional().default(null),
  description: z.string().nullable(),
  boundary_geojson: geoJsonSchema.optional().default(null),
  center_lat: z.number().nullable().optional().default(null),
  center_lng: z.number().nullable().optional().default(null),
  radius_meters: z.number().int().nullable().optional().default(null),
  area_sq_km: z.coerce.number().nullable().optional().default(null),
  population_estimate: z.number().int().nullable().optional().default(null),
  is_active: z.boolean().optional().default(true),
  deactivated_at: z.string().nullable().optional().default(null),
})

const categorySchema = z.object({
  id: uuid,
  name: z.string(),
  description: z.string().nullable(),
  active: z.boolean(),
})

const workerSchema = z.object({
  id: uuid,
  profile_id: uuid,
  employee_number: z.string(),
  ward_id: uuid.nullable().optional().default(null),
  availability_status: z.enum(['available', 'unavailable', 'on_leave']),
  profile: profileSchema.pick({
    full_name: true,
    email: true,
    phone: true,
    address: true,
    account_status: true,
  }),
})

const scheduleSchema = z.object({
  id: uuid,
  ward_id: uuid,
  category_id: uuid,
  scheduled_date: z.string(),
  scheduled_time: z.string(),
  schedule_status: z.enum(['scheduled', 'completed', 'cancelled']),
  assigned_worker_id: uuid.nullable().optional().default(null),
  vehicle_number: z.string().nullable().optional().default(null),
  route_notes: z.string().nullable().optional().default(null),
  collection_area: z.string().nullable().optional().default(null),
  task_deadline: z.string().nullable().optional().default(null),
  latitude: z.number().nullable().optional().default(null),
  longitude: z.number().nullable().optional().default(null),
})

const logSchema = z.object({
  id: uuid,
  actor_id: uuid.nullable(),
  action: z.string(),
  entity_type: z.string(),
  entity_id: uuid,
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
})

function assertError(error: { message: string } | null): void {
  if (error) throw error
}

export interface AdminProfile {
  id: string
  full_name: string | null
  email: string
  phone: string | null
  address: string | null
  ward_id: string | null
  ward_verified: boolean
  role: z.infer<typeof role>
  account_status: z.infer<typeof accountStatus>
  created_at: string
}

export interface AdminWorker {
  id: string
  profile_id: string
  employee_number: string
  ward_id: string | null
  availability_status: 'available' | 'unavailable' | 'on_leave'
  profile: {
    full_name: string | null
    email: string
    phone: string | null
    address: string | null
    account_status: z.infer<typeof accountStatus>
  }
  active_tasks: number
  completed_tasks: number
}

export interface AdminWard {
  id: string
  ward_number: number
  ward_name: string
  ward_code: string | null
  description: string | null
  boundary_geojson: WardBoundaryGeoJson | null
  center_lat: number | null
  center_lng: number | null
  radius_meters: number | null
  area_sq_km: number | null
  population_estimate: number | null
  is_active: boolean
  deactivated_at: string | null
  complaint_count: number
  citizen_count: number
  worker_count: number
}

export interface WardAdminAssignment {
  id: string
  ward_id: string
  profile_id: string
  ward_number: number
  ward_name: string
  admin_name: string
  admin_email: string
  created_at: string
}

export interface WardCleanlinessRank {
  ward_id: string
  ward_number: number
  ward_name: string
  total_complaints: number
  resolved_complaints: number
  pending_complaints: number
  urgent_open_complaints: number
  collected_kg: number
  avg_rating: number | null
  rating_count: number
  cleanliness_score: number | null
}

export interface AdminStats {
  wards: number
  citizens: number
  workers: number
  complaints: number
  pendingComplaints: number
  resolvedComplaints: number
  activeTasks: number
  collectedRecords: number
  collectedQuantities: Record<'kg' | 'tonne' | 'bag' | 'm3', number>
}

export async function getAdminStats(assignedWardIds?: string[]): Promise<AdminStats> {
  if (assignedWardIds && assignedWardIds.length === 0) {
    return {
      wards: 0,
      citizens: 0,
      workers: 0,
      complaints: 0,
      pendingComplaints: 0,
      resolvedComplaints: 0,
      activeTasks: 0,
      collectedRecords: 0,
      collectedQuantities: { kg: 0, tonne: 0, bag: 0, m3: 0 },
    }
  }

  const client = getSupabaseClient()
  const [wardsRes, citizens, workers, complaints, pending, resolved, active, records] =
    await Promise.all([
      assignedWardIds && assignedWardIds.length > 0
        ? client
            .from('wards')
            .select('id', { count: 'exact', head: true })
            .in('id', assignedWardIds)
        : client.from('wards').select('id', { count: 'exact', head: true }),
      client
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'citizen'),
      client.from('workers').select('id', { count: 'exact', head: true }),
      client.from('complaints').select('id', { count: 'exact', head: true }),
      client
        .from('complaints')
        .select('id', { count: 'exact', head: true })
        .in('status', ['submitted', 'verified', 'assigned', 'in_progress']),
      client
        .from('complaints')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'resolved'),
      client
        .from('collection_tasks')
        .select('id', { count: 'exact', head: true })
        .in('task_status', ['assigned', 'in_progress']),
      client.from('collection_records').select('waste_quantity, quantity_unit'),
    ])
  for (const result of [
    wardsRes,
    citizens,
    workers,
    complaints,
    pending,
    resolved,
    active,
    records,
  ]) {
    assertError(result.error)
  }

  const quantities = { kg: 0, tonne: 0, bag: 0, m3: 0 }
  for (const record of z
    .array(
      z.object({
        waste_quantity: z.coerce.number(),
        quantity_unit: z.enum(['kg', 'tonne', 'bag', 'm3']),
      }),
    )
    .parse(records.data))
    quantities[record.quantity_unit] += record.waste_quantity

  return {
    wards: wardsRes.count ?? 0,
    citizens: citizens.count ?? 0,
    workers: workers.count ?? 0,
    complaints: complaints.count ?? 0,
    pendingComplaints: pending.count ?? 0,
    resolvedComplaints: resolved.count ?? 0,
    activeTasks: active.count ?? 0,
    collectedRecords: records.data?.length ?? 0,
    collectedQuantities: quantities,
  }
}

export async function listAdminProfiles(
  search: string,
  offset: number,
  limit: number,
  roleFilter: 'all' | 'citizen' | 'worker' | 'ward_admin' | 'super_admin' = 'all',
): Promise<{ profiles: AdminProfile[]; total: number }> {
  let query = getSupabaseClient()
    .from('profiles')
    .select(
      'id, full_name, email, phone, address, ward_id, ward_verified, role, account_status, created_at',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  if (roleFilter === 'all') {
    query = query.in('role', ['citizen', 'worker', 'ward_admin', 'super_admin', 'admin'])
  } else {
    query = query.eq('role', roleFilter)
  }

  if (search.trim()) {
    const term = search.trim()
    query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`)
  }

  const { data, error, count } = await query
  assertError(error)
  return { profiles: z.array(profileSchema).parse(data), total: count ?? 0 }
}

export async function setAdminProfileAccess(
  profileId: string,
  targetRole: 'citizen' | 'worker',
  status: 'active' | 'suspended' | 'disabled',
): Promise<void> {
  const parsed = z
    .object({
      profileId: uuid,
      targetRole: z.enum(['citizen', 'worker']),
      status: accountStatus,
    })
    .parse({ profileId, targetRole, status })
  const { error } = await getSupabaseClient().rpc('pwm_admin_set_profile_access', {
    target_profile_id: parsed.profileId,
    target_role: parsed.targetRole,
    target_status: parsed.status,
  })
  assertError(error)
}

export async function setSuperAdminUserRole(
  profileId: string,
  targetRole: 'citizen' | 'ward_admin' | 'super_admin',
): Promise<void> {
  const parsed = z
    .object({
      profileId: uuid,
      targetRole: z.enum(['citizen', 'ward_admin', 'super_admin']),
    })
    .parse({ profileId, targetRole })
  const { error } = await getSupabaseClient().rpc('pwm_super_admin_set_role', {
    target_profile_id: parsed.profileId,
    target_role: parsed.targetRole,
  })
  assertError(error)
}

export async function assignWardAdminToWard(input: {
  profileId: string
  wardId: string
  assign: boolean
}): Promise<void> {
  const parsed = z
    .object({
      profileId: uuid,
      wardId: uuid,
      assign: z.boolean(),
    })
    .parse(input)
  const { error } = await getSupabaseClient().rpc('pwm_super_admin_assign_ward_admin', {
    target_profile_id: parsed.profileId,
    target_ward_id: parsed.wardId,
    assign: parsed.assign,
  })
  assertError(error)
}

export async function listWardAdminAssignments(): Promise<WardAdminAssignment[]> {
  const client = getSupabaseClient()
  const [assignRes, wardsRes, profilesRes] = await Promise.all([
    client
      .from('ward_admins')
      .select('id, ward_id, profile_id, created_at')
      .order('created_at', { ascending: false }),
    client.from('wards').select('id, ward_number, ward_name'),
    client.from('profiles').select('id, full_name, email'),
  ])
  for (const r of [assignRes, wardsRes, profilesRes]) assertError(r.error)

  const wardsById = new Map(
    z
      .array(z.object({ id: uuid, ward_number: z.number(), ward_name: z.string() }))
      .parse(wardsRes.data)
      .map((w) => [w.id, w]),
  )
  const profilesById = new Map(
    z
      .array(
        z.object({
          id: uuid,
          full_name: z.string().nullable(),
          email: z.string().email(),
        }),
      )
      .parse(profilesRes.data)
      .map((p) => [p.id, p]),
  )

  return z
    .array(
      z.object({
        id: uuid,
        ward_id: uuid,
        profile_id: uuid,
        created_at: z.string(),
      }),
    )
    .parse(assignRes.data)
    .map((row) => {
      const ward = wardsById.get(row.ward_id)
      const prof = profilesById.get(row.profile_id)
      return {
        ...row,
        ward_number: ward?.ward_number ?? 0,
        ward_name: ward?.ward_name ?? 'Unknown ward',
        admin_name: prof?.full_name ?? 'Unnamed admin',
        admin_email: prof?.email ?? 'Unavailable',
      }
    })
}

export async function updateAdminProfileDetails(input: {
  profileId: string
  fullName: string
  phone: string
  address: string
}): Promise<void> {
  const parsed = z
    .object({
      profileId: uuid,
      fullName: z.string().max(160),
      phone: z.string().max(32),
      address: z.string().max(500),
    })
    .parse(input)
  const { error } = await getSupabaseClient().rpc('pwm_admin_update_profile_details', {
    target_profile_id: parsed.profileId,
    target_full_name: parsed.fullName,
    target_phone: parsed.phone,
    target_address: parsed.address,
  })
  assertError(error)
}

export async function listAdminWorkers(): Promise<AdminWorker[]> {
  const { data, error } = await getSupabaseClient()
    .from('workers')
    .select(
      'id, profile_id, employee_number, ward_id, availability_status, profile:profiles!workers_profile_id_fkey(full_name, email, phone, address, account_status)',
    )
    .order('employee_number')
  assertError(error)
  const workers = z.array(workerSchema).parse(data)
  const { data: taskData, error: taskError } = await getSupabaseClient()
    .from('collection_tasks')
    .select('worker_id, task_status')
  assertError(taskError)
  const counts = new Map<string, { active: number; completed: number }>()
  for (const task of z
    .array(z.object({ worker_id: uuid, task_status: z.string() }))
    .parse(taskData)) {
    const current = counts.get(task.worker_id) ?? { active: 0, completed: 0 }
    if (task.task_status === 'assigned' || task.task_status === 'in_progress')
      current.active += 1
    if (task.task_status === 'completed') current.completed += 1
    counts.set(task.worker_id, current)
  }
  return workers.map((worker) => ({
    ...worker,
    active_tasks: counts.get(worker.id)?.active ?? 0,
    completed_tasks: counts.get(worker.id)?.completed ?? 0,
  }))
}

export async function updateAdminWorkerDetails(input: {
  workerId: string
  fullName: string
  phone: string
  address: string
  employeeNumber: string
  availabilityStatus: 'available' | 'unavailable' | 'on_leave'
}): Promise<void> {
  const parsed = z
    .object({
      workerId: uuid,
      fullName: z.string().trim().min(2).max(160),
      phone: z.string().max(32),
      address: z.string().max(500),
      employeeNumber: z.string().trim().min(1).max(64),
      availabilityStatus: z.enum(['available', 'unavailable', 'on_leave']),
    })
    .parse(input)

  const { error } = await getSupabaseClient().rpc('pwm_admin_update_worker', {
    target_worker_id: parsed.workerId,
    target_full_name: parsed.fullName,
    target_phone: parsed.phone,
    target_address: parsed.address,
    target_employee_number: parsed.employeeNumber,
    target_availability: parsed.availabilityStatus,
  })
  assertError(error)
}

export async function setSuperAdminWorkerStatus(input: {
  workerId: string
  accountStatus: 'active' | 'suspended' | 'disabled'
}): Promise<void> {
  const parsed = z
    .object({
      workerId: uuid,
      accountStatus: z.enum(['active', 'suspended', 'disabled']),
    })
    .parse(input)

  const { error } = await getSupabaseClient().rpc('pwm_super_admin_set_worker_status', {
    target_worker_id: parsed.workerId,
    target_status: parsed.accountStatus,
  })
  assertError(error)
}

export async function listLiveWorkerLocations(): Promise<WorkerLiveLocation[]> {
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('worker_locations')
    .select(
      'worker_id, is_sharing_enabled, latitude, longitude, accuracy_meters, heading, speed_mps, last_updated_at',
    )
    .eq('is_sharing_enabled', true)
  assertError(error)

  const rows = z
    .array(
      z.object({
        worker_id: uuid,
        is_sharing_enabled: z.boolean(),
        latitude: z.number().nullable(),
        longitude: z.number().nullable(),
        accuracy_meters: z.number().nullable(),
        heading: z.number().nullable(),
        speed_mps: z.number().nullable(),
        last_updated_at: z.string(),
      }),
    )
    .parse(data ?? [])

  if (!rows.length) return []

  const { data: workerRows, error: wError } = await client
    .from('workers')
    .select(
      'id, employee_number, ward_id, profile:profiles!workers_profile_id_fkey(full_name)',
    )
    .in(
      'id',
      rows.map((r) => r.worker_id),
    )
  assertError(wError)

  const workerMap = new Map(
    z
      .array(
        z.object({
          id: uuid,
          employee_number: z.string(),
          ward_id: uuid.nullable(),
          profile: z.object({ full_name: z.string().nullable() }).nullable(),
        }),
      )
      .parse(workerRows ?? [])
      .map((w) => [w.id, w]),
  )

  return rows.map((row) => {
    const worker = workerMap.get(row.worker_id)
    return {
      ...row,
      employee_number: worker?.employee_number ?? 'Worker',
      worker_name: worker?.profile?.full_name ?? worker?.employee_number ?? 'Worker',
      ward_id: worker?.ward_id ?? null,
    }
  })
}

export async function listAdminWards(assignedWardIds?: string[]): Promise<AdminWard[]> {
  const client = getSupabaseClient()
  let wardQuery = client
    .from('wards')
    .select(
      'id, ward_number, ward_name, ward_code, description, boundary_geojson, center_lat, center_lng, radius_meters, area_sq_km, population_estimate, is_active, deactivated_at',
    )
    .order('ward_number')
  if (assignedWardIds && assignedWardIds.length > 0) {
    wardQuery = wardQuery.in('id', assignedWardIds)
  } else if (assignedWardIds && assignedWardIds.length === 0) {
    return []
  }

  const [wardsRes, complaintsRes, citizensRes, workersRes] = await Promise.all([
    wardQuery,
    client.from('complaints').select('ward_id'),
    client
      .from('profiles')
      .select('ward_id')
      .eq('role', 'citizen')
      .not('ward_id', 'is', null),
    client.from('workers').select('ward_id').not('ward_id', 'is', null),
  ])
  for (const res of [wardsRes, complaintsRes, citizensRes, workersRes]) {
    assertError(res.error)
  }

  const wards = z.array(wardRowSchema).parse(wardsRes.data)
  const countMap = (items: Array<{ ward_id: string | null }>) => {
    const m = new Map<string, number>()
    for (const item of items) {
      if (item.ward_id) m.set(item.ward_id, (m.get(item.ward_id) ?? 0) + 1)
    }
    return m
  }

  const complaintCounts = countMap(
    z.array(z.object({ ward_id: uuid })).parse(complaintsRes.data),
  )
  const citizenCounts = countMap(
    z.array(z.object({ ward_id: uuid.nullable() })).parse(citizensRes.data),
  )
  const workerCounts = countMap(
    z.array(z.object({ ward_id: uuid.nullable() })).parse(workersRes.data),
  )

  return wards.map((ward) => ({
    ...ward,
    complaint_count: complaintCounts.get(ward.id) ?? 0,
    citizen_count: citizenCounts.get(ward.id) ?? 0,
    worker_count: workerCounts.get(ward.id) ?? 0,
  }))
}

export async function saveAdminWard(input: {
  id?: string
  wardNumber: number
  name: string
  wardCode?: string
  description: string
  boundaryGeoJson?: WardBoundaryGeoJson | null
  centerLat?: number | null
  centerLng?: number | null
  radiusMeters?: number | null
  areaSqKm?: number | null
  populationEstimate?: number | null
}): Promise<void> {
  const parsed = z
    .object({
      id: uuid.optional(),
      wardNumber: z.number().int().positive(),
      name: z.string().trim().min(1).max(120),
      wardCode: z.string().trim().max(40).optional(),
      description: z.string().max(2000),
      boundaryGeoJson: geoJsonSchema.optional(),
      centerLat: z.number().min(-90).max(90).nullable().optional(),
      centerLng: z.number().min(-180).max(180).nullable().optional(),
      radiusMeters: z.number().int().min(50).max(100000).nullable().optional(),
      areaSqKm: z.number().positive().nullable().optional(),
      populationEstimate: z.number().int().nonnegative().nullable().optional(),
    })
    .parse(input)

  const payload = {
    ward_number: parsed.wardNumber,
    ward_name: parsed.name,
    ward_code: parsed.wardCode?.trim() || null,
    description: parsed.description.trim() || null,
    boundary_geojson: parsed.boundaryGeoJson ?? null,
    center_lat: parsed.centerLat ?? null,
    center_lng: parsed.centerLng ?? null,
    radius_meters: parsed.radiusMeters ?? null,
    area_sq_km: parsed.areaSqKm ?? null,
    population_estimate: parsed.populationEstimate ?? null,
  }

  const client = getSupabaseClient()
  const query = parsed.id
    ? client.from('wards').update(payload).eq('id', parsed.id).select('id').single()
    : client.from('wards').insert(payload).select('id').single()
  const { data: savedWard, error } = await query
  assertError(error)

  if (savedWard?.id) {
    const { error: boundaryErr } = await client.from('ward_boundaries').upsert(
      {
        ward_id: savedWard.id as string,
        boundary_geojson: payload.boundary_geojson,
        center_lat: payload.center_lat,
        center_lng: payload.center_lng,
        radius_meters: payload.radius_meters,
      },
      { onConflict: 'ward_id' },
    )
    assertError(boundaryErr)
  }
}

export async function setSuperAdminWardActive(
  wardId: string,
  active: boolean,
): Promise<void> {
  const parsed = z.object({ wardId: uuid, active: z.boolean() }).parse({ wardId, active })
  const { error } = await getSupabaseClient().rpc('pwm_super_admin_set_ward_active', {
    target_ward_id: parsed.wardId,
    active: parsed.active,
  })
  assertError(error)
}

export interface WardDetailWorkspaceData {
  citizens: Array<{
    id: string
    full_name: string | null
    email: string
    phone: string | null
    account_status: string
    created_at: string
  }>
  workers: Array<{
    id: string
    employee_number: string
    availability_status: string
    full_name: string | null
    email: string
  }>
  complaints: Array<{
    id: string
    complaint_number: string
    title: string
    status: string
    priority: string
    ward_verified: boolean
    ward_match_method: string
    created_at: string
  }>
  schedules: Array<{
    id: string
    scheduled_date: string
    scheduled_time: string
    schedule_status: string
    vehicle_number: string | null
    route_notes: string | null
    category_name: string
  }>
  stats: {
    totalComplaints: number
    pendingComplaints: number
    resolvedComplaints: number
    citizens: number
    workers: number
    schedules: number
  }
}

export async function getWardDetailWorkspace(
  wardId: string,
): Promise<WardDetailWorkspaceData> {
  const validWardId = uuid.parse(wardId)
  const client = getSupabaseClient()

  const [citizensRes, workersRes, complaintsRes, schedulesRes, categoriesRes] =
    await Promise.all([
      client
        .from('profiles')
        .select('id, full_name, email, phone, account_status, created_at')
        .eq('ward_id', validWardId)
        .eq('role', 'citizen')
        .order('created_at', { ascending: false })
        .limit(100),
      client
        .from('workers')
        .select(
          'id, employee_number, availability_status, profile:profiles!workers_profile_id_fkey(full_name, email)',
        )
        .eq('ward_id', validWardId)
        .order('employee_number'),
      client
        .from('complaints')
        .select(
          'id, complaint_number, title, status, priority, ward_verified, ward_match_method, created_at',
        )
        .eq('ward_id', validWardId)
        .order('created_at', { ascending: false })
        .limit(100),
      client
        .from('collection_schedules')
        .select(
          'id, category_id, scheduled_date, scheduled_time, schedule_status, vehicle_number, route_notes',
        )
        .eq('ward_id', validWardId)
        .order('scheduled_date', { ascending: true })
        .limit(50),
      client.from('waste_categories').select('id, name'),
    ])

  for (const res of [
    citizensRes,
    workersRes,
    complaintsRes,
    schedulesRes,
    categoriesRes,
  ]) {
    assertError(res.error)
  }

  const citizens = z
    .array(
      z.object({
        id: uuid,
        full_name: z.string().nullable(),
        email: z.string(),
        phone: z.string().nullable(),
        account_status: z.string(),
        created_at: z.string(),
      }),
    )
    .parse(citizensRes.data ?? [])

  const workers = z
    .array(
      z.object({
        id: uuid,
        employee_number: z.string(),
        availability_status: z.string(),
        profile: z
          .object({
            full_name: z.string().nullable(),
            email: z.string(),
          })
          .nullable(),
      }),
    )
    .parse(workersRes.data ?? [])
    .map((w) => ({
      id: w.id,
      employee_number: w.employee_number,
      availability_status: w.availability_status,
      full_name: w.profile?.full_name ?? null,
      email: w.profile?.email ?? 'Unavailable',
    }))

  const complaints = z
    .array(
      z.object({
        id: uuid,
        complaint_number: z.string(),
        title: z.string(),
        status: z.string(),
        priority: z.string(),
        ward_verified: z.boolean().optional().default(false),
        ward_match_method: z.string().optional().default('manual'),
        created_at: z.string(),
      }),
    )
    .parse(complaintsRes.data ?? [])

  const categoriesById = new Map(
    z
      .array(z.object({ id: uuid, name: z.string() }))
      .parse(categoriesRes.data ?? [])
      .map((c) => [c.id, c.name]),
  )

  const schedules = z
    .array(
      z.object({
        id: uuid,
        category_id: uuid,
        scheduled_date: z.string(),
        scheduled_time: z.string(),
        schedule_status: z.string(),
        vehicle_number: z.string().nullable().optional().default(null),
        route_notes: z.string().nullable().optional().default(null),
      }),
    )
    .parse(schedulesRes.data ?? [])
    .map((s) => ({
      id: s.id,
      scheduled_date: s.scheduled_date,
      scheduled_time: s.scheduled_time,
      schedule_status: s.schedule_status,
      vehicle_number: s.vehicle_number,
      route_notes: s.route_notes,
      category_name: categoriesById.get(s.category_id) ?? 'Category',
    }))

  const pendingStatuses = new Set(['submitted', 'verified', 'assigned', 'in_progress'])
  return {
    citizens,
    workers,
    complaints,
    schedules,
    stats: {
      totalComplaints: complaints.length,
      pendingComplaints: complaints.filter((c) => pendingStatuses.has(c.status)).length,
      resolvedComplaints: complaints.filter((c) => c.status === 'resolved').length,
      citizens: citizens.length,
      workers: workers.length,
      schedules: schedules.length,
    },
  }
}

export async function listSmartBins(): Promise<SmartBinRecord[]> {
  const client = getSupabaseClient()
  const [binsRes, wardsRes] = await Promise.all([
    client
      .from('smart_bins')
      .select(
        'id, bin_code, qr_token, device_id, sensor_model, sensor_protocol, ward_id, location_name, latitude, longitude, bin_type, capacity_liters, fill_level_percent, battery_percent, sensor_status, last_telemetry_at, is_active',
      )
      .order('bin_code', { ascending: true }),
    client.from('wards').select('id, ward_number, ward_name'),
  ])
  assertError(binsRes.error)
  assertError(wardsRes.error)

  const wardsById = new Map(
    z
      .array(z.object({ id: uuid, ward_number: z.number(), ward_name: z.string() }))
      .parse(wardsRes.data)
      .map((w) => [w.id, w]),
  )

  return z
    .array(
      z.object({
        id: uuid,
        bin_code: z.string(),
        qr_token: z.string(),
        device_id: z.string().nullable().optional().default(null),
        sensor_model: z.string().nullable().optional().default(null),
        sensor_protocol: z.string().nullable().optional().default(null),
        ward_id: uuid,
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
    .parse(binsRes.data ?? [])
    .map((bin) => {
      const ward = wardsById.get(bin.ward_id)
      return {
        ...bin,
        ward_number: ward?.ward_number,
        ward_name: ward?.ward_name,
      }
    })
}

export async function saveSmartBin(input: {
  id?: string
  binCode: string
  deviceId?: string | null
  sensorModel?: string | null
  sensorProtocol?: string | null
  wardId: string
  locationName: string
  latitude: number | null
  longitude: number | null
  binType: SmartBinRecord['bin_type']
  capacityLiters: number
  isActive: boolean
}): Promise<void> {
  const parsed = z
    .object({
      id: uuid.optional(),
      binCode: z.string().trim().min(2).max(64),
      deviceId: z.string().trim().max(160).nullable().optional(),
      sensorModel: z.string().trim().max(120).nullable().optional(),
      sensorProtocol: z.string().trim().max(80).nullable().optional(),
      wardId: uuid,
      locationName: z.string().trim().min(2).max(200),
      latitude: z.number().min(-90).max(90).nullable(),
      longitude: z.number().min(-180).max(180).nullable(),
      binType: z.enum([
        'organic',
        'recyclable',
        'plastic',
        'hazardous',
        'mixed',
        'e_waste',
      ]),
      capacityLiters: z.number().int().min(20).max(50000),
      isActive: z.boolean(),
    })
    .refine((v) => (v.latitude === null) === (v.longitude === null), {
      message: 'Provide both latitude and longitude together.',
    })
    .parse(input)

  const payload = {
    bin_code: parsed.binCode,
    device_id: parsed.deviceId?.trim() || null,
    sensor_model: parsed.sensorModel?.trim() || null,
    sensor_protocol: parsed.sensorProtocol?.trim() || null,
    ward_id: parsed.wardId,
    location_name: parsed.locationName,
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    bin_type: parsed.binType,
    capacity_liters: parsed.capacityLiters,
    is_active: parsed.isActive,
  }

  const query = parsed.id
    ? getSupabaseClient().from('smart_bins').update(payload).eq('id', parsed.id)
    : getSupabaseClient().from('smart_bins').insert(payload)
  const { error } = await query
  assertError(error)
}

export async function recordSmartBinTelemetry(input: {
  binId: string
  fillLevelPercent: number
  batteryPercent?: number | null
  sensorStatus?: 'online' | 'offline' | 'maintenance'
}): Promise<void> {
  const parsed = z
    .object({
      binId: uuid,
      fillLevelPercent: z.number().min(0).max(100),
      batteryPercent: z.number().min(0).max(100).nullable().optional(),
      sensorStatus: z.enum(['online', 'offline', 'maintenance']).optional(),
    })
    .parse(input)

  const { error } = await getSupabaseClient().rpc('pwm_admin_record_bin_telemetry', {
    target_bin_id: parsed.binId,
    target_fill_level: parsed.fillLevelPercent,
    target_battery: parsed.batteryPercent ?? null,
    target_temp: null,
    target_status: parsed.sensorStatus ?? 'online',
  })
  assertError(error)
}

export async function listWardCleanlinessRanking(): Promise<WardCleanlinessRank[]> {
  const { data, error } = await getSupabaseClient().rpc(
    'pwm_get_ward_cleanliness_ranking',
  )
  assertError(error)
  return z
    .array(
      z.object({
        ward_id: uuid,
        ward_number: z.number().int(),
        ward_name: z.string(),
        total_complaints: z.coerce.number().int(),
        resolved_complaints: z.coerce.number().int(),
        pending_complaints: z.coerce.number().int(),
        urgent_open_complaints: z.coerce.number().int(),
        collected_kg: z.coerce.number(),
        avg_rating: z.coerce.number().nullable(),
        rating_count: z.coerce.number().int(),
        cleanliness_score: z.coerce.number().nullable(),
      }),
    )
    .parse(data ?? [])
}

export async function sendTargetedNotification(input: {
  userId: string
  title: string
  message: string
  type: 'complaint_update' | 'task_assignment' | 'schedule_update' | 'system'
}): Promise<void> {
  await invokeBackendFunction('create-notification', input)
}

export async function listAdminCategories() {
  const { data, error } = await getSupabaseClient()
    .from('waste_categories')
    .select('id, name, description, active')
    .order('name')
  assertError(error)
  return z.array(categorySchema).parse(data)
}

export async function saveAdminCategory(input: {
  id?: string
  name: string
  description: string
  active: boolean
}): Promise<void> {
  const parsed = z
    .object({
      id: uuid.optional(),
      name: z.string().trim().min(1).max(100),
      description: z.string().max(2000),
      active: z.boolean(),
    })
    .parse(input)
  const values = {
    name: parsed.name,
    description: parsed.description.trim() || null,
    active: parsed.active,
  }
  const query = parsed.id
    ? getSupabaseClient().from('waste_categories').update(values).eq('id', parsed.id)
    : getSupabaseClient().from('waste_categories').insert(values)
  const { error } = await query
  assertError(error)
}

export async function listAdminSchedules() {
  const { data, error } = await getSupabaseClient()
    .from('collection_schedules')
    .select(
      'id, ward_id, category_id, scheduled_date, scheduled_time, schedule_status, assigned_worker_id, vehicle_number, route_notes, collection_area, task_deadline, latitude, longitude',
    )
    .order('scheduled_date')
    .order('scheduled_time')
    .limit(100)
  assertError(error)
  return z.array(scheduleSchema).parse(data)
}

export async function saveAdminSchedule(input: {
  scheduleId?: string
  wardId: string
  categoryId: string
  date: string
  time: string
  assignedWorkerId?: string | null
  vehicleNumber?: string
  routeNotes?: string
  collectionArea?: string
  deadline?: string | null
  latitude?: number | null
  longitude?: number | null
  status?: 'scheduled' | 'completed' | 'cancelled'
}): Promise<void> {
  const parsed = z
    .object({
      wardId: uuid,
      categoryId: uuid,
      date: z.string().date(),
      time: z.string().min(4),
      assignedWorkerId: uuid.nullable().optional(),
      vehicleNumber: z.string().max(40).optional(),
      routeNotes: z.string().max(500).optional(),
      scheduleId: uuid.optional(),
      collectionArea: z.string().max(200).optional(),
      deadline: z.string().datetime({ offset: true }).nullable().optional(),
      latitude: z.number().min(-90).max(90).nullable().optional(),
      longitude: z.number().min(-180).max(180).nullable().optional(),
      status: z
        .enum(['scheduled', 'completed', 'cancelled'])
        .optional()
        .default('scheduled'),
    })
    .parse(input)
  const { error } = await getSupabaseClient().rpc('pwm_admin_upsert_schedule', {
    target_schedule_id: parsed.scheduleId ?? null,
    target_ward_id: parsed.wardId,
    target_category_id: parsed.categoryId,
    target_date: parsed.date,
    target_time: parsed.time,
    target_status: parsed.status,
    target_worker_id: parsed.assignedWorkerId ?? null,
    clear_worker: false,
    target_vehicle_number: parsed.vehicleNumber?.trim() || null,
    target_route_notes: parsed.routeNotes?.trim() || null,
    target_collection_area: parsed.collectionArea?.trim() || null,
    target_deadline: parsed.deadline ?? null,
    target_latitude: parsed.latitude ?? null,
    target_longitude: parsed.longitude ?? null,
  })
  assertError(error)
}

export async function updateAdminSchedule(input: {
  scheduleId: string
  status: 'scheduled' | 'completed' | 'cancelled'
  assignedWorkerId?: string | null
  clearWorker?: boolean
}): Promise<void> {
  const parsed = z
    .object({
      scheduleId: uuid,
      status: z.enum(['scheduled', 'completed', 'cancelled']),
      assignedWorkerId: uuid.nullable().optional(),
      clearWorker: z.boolean().optional().default(false),
    })
    .parse(input)
  const { error } = await getSupabaseClient().rpc('pwm_admin_upsert_schedule', {
    target_schedule_id: parsed.scheduleId,
    target_status: parsed.status,
    target_worker_id: parsed.assignedWorkerId ?? null,
    clear_worker: parsed.clearWorker,
  })
  assertError(error)
}

export async function listAdminActivityLogs() {
  const { data, error } = await getSupabaseClient()
    .from('activity_logs')
    .select('id, actor_id, action, entity_type, entity_id, metadata, created_at')
    .order('created_at', { ascending: false })
    .limit(100)
  assertError(error)
  return z.array(logSchema).parse(data)
}

export async function listAdminSettings() {
  const { data, error } = await getSupabaseClient()
    .from('system_settings')
    .select('key, value, description')
    .order('key')
  assertError(error)
  return z
    .array(
      z.object({
        key: z.string(),
        value: z.string(),
        description: z.string().nullable(),
      }),
    )
    .parse(data)
}

export async function saveAdminSetting(key: string, value: string): Promise<void> {
  const parsed = z
    .object({
      key: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
      value: z.string().max(5000),
    })
    .parse({ key, value })
  const { error } = await getSupabaseClient()
    .from('system_settings')
    .upsert({ key: parsed.key, value: parsed.value }, { onConflict: 'key' })
  assertError(error)
}

export async function createManagedStaffAccount(input: {
  targetRole: 'ward_admin' | 'worker'
  fullName: string
  email: string
  phone: string
  address: string
  password: string
  wardId: string
  employeeNumber?: string
}): Promise<{
  profileId: string
  email: string
  role: 'ward_admin' | 'worker'
  wardId: string
  workerId?: string
}> {
  const parsed = z
    .object({
      targetRole: z.enum(['ward_admin', 'worker']),
      fullName: z.string().trim().min(2).max(160),
      email: z.string().trim().email().max(320),
      phone: z.string().trim().min(7).max(32),
      address: z.string().trim().min(3).max(500),
      password: z.string().min(8).max(72),
      wardId: uuid,
      employeeNumber: z.string().trim().max(64).optional(),
    })
    .superRefine((val, ctx) => {
      if (val.targetRole === 'worker' && !val.employeeNumber?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Employee number is required when creating a field worker.',
          path: ['employeeNumber'],
        })
      }
    })
    .parse(input)

  return invokeBackendFunction('create-staff-account', {
    targetRole: parsed.targetRole,
    fullName: parsed.fullName,
    email: parsed.email.toLowerCase(),
    phone: parsed.phone,
    address: parsed.address,
    password: parsed.password,
    wardId: parsed.wardId,
    ...(parsed.targetRole === 'worker'
      ? { employeeNumber: parsed.employeeNumber?.trim() }
      : {}),
  })
}

export async function verifyAdminCitizenWard(input: {
  profileId: string
  wardId: string
  note?: string
}): Promise<void> {
  const parsed = z
    .object({
      profileId: uuid,
      wardId: uuid,
      note: z.string().max(500).optional(),
    })
    .parse(input)

  const { error } = await getSupabaseClient().rpc('pwm_admin_verify_citizen_ward', {
    target_profile_id: parsed.profileId,
    target_ward_id: parsed.wardId,
    correction_note: parsed.note?.trim() || null,
  })
  assertError(error)
}

export type AdminCategory = z.infer<typeof categorySchema>
export type AdminSchedule = z.infer<typeof scheduleSchema>
export type AdminActivityLog = z.infer<typeof logSchema>
export type { ComplaintPriority }

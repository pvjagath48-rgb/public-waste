import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase.ts'

const uuid = z.string().uuid()
const MAX_ANALYTICS_ROWS = 10000

export interface AnalyticsFilters {
  from: string
  to: string
  wardId: string
  categoryId: string
  workerId: string
}

export interface WardComparisonRow {
  ward: string
  wardId: string
  totalComplaints: number
  pendingComplaints: number
  resolvedComplaints: number
  resolutionRatePercent: number | null
  collections: number
  quantityKg: number
}

export interface AnalyticsData {
  filters: AnalyticsFilters
  totals: {
    complaints: number
    pending: number
    resolved: number
    tasks: number
    completedTasks: number
    collectionEfficiency: number | null
    averageResolutionHours: number | null
  }
  complaintTrend: Array<{ period: string; complaints: number; resolved: number }>
  collectionTrend: Array<{
    period: string
    collections: number
    quantityKg: number
    mixedUnits: number
  }>
  wardWaste: Array<{
    ward: string
    collections: number
    quantityKg: number
    mixedUnits: number
  }>
  wardComparison: WardComparisonRow[]
  categoryDistribution: Array<{ category: string; complaints: number }>
  workerPerformance: Array<{
    worker: string
    assigned: number
    completed: number
    efficiency: number | null
    averageCompletionHours: number | null
    collectedKg: number
  }>
  complaintReport: Array<{
    complaint: string
    status: string
    category: string
    ward: string
    created: string
    resolved: string
  }>
  collectionReport: Array<{
    task: string
    worker: string
    quantity: number
    unit: string
    completed: string
  }>
  wardReport: Array<{
    ward: string
    complaints: number
    resolved: number
    collections: number
    quantityKg: number
  }>
  categoryReport: Array<{ category: string; complaints: number }>
}

function assertError(error: { message: string } | null): void {
  if (error) throw error
}
function periodFor(value: string, mode: 'month' | 'week'): string {
  const date = new Date(value)
  if (mode === 'month') return value.slice(0, 7)
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() - day + 1)
  return date.toISOString().slice(0, 10)
}
function quantityInKg(quantity: number, unit: string): number | null {
  if (unit === 'kg') return quantity
  if (unit === 'tonne') return quantity * 1000
  return null
}
function addQuantity(
  target: { quantityKg: number; mixedUnits: number },
  quantity: number,
  unit: string,
): void {
  const kg = quantityInKg(quantity, unit)
  if (kg === null) target.mixedUnits += quantity
  else target.quantityKg += kg
}
function average(values: number[]): number | null {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null
}

export async function getAdminAnalytics(
  filters: AnalyticsFilters,
): Promise<AnalyticsData> {
  const parsed = z
    .object({
      from: z.string().date(),
      to: z.string().date(),
      wardId: z.string(),
      categoryId: z.string(),
      workerId: z.string(),
    })
    .parse(filters)
  const client = getSupabaseClient()
  let complaintQuery = client
    .from('complaints')
    .select('id, complaint_number, status, category_id, ward_id, created_at')
    .gte('created_at', `${parsed.from}T00:00:00Z`)
    .lte('created_at', `${parsed.to}T23:59:59Z`)
    .order('created_at', { ascending: true })
    .limit(MAX_ANALYTICS_ROWS)
  if (parsed.wardId) complaintQuery = complaintQuery.eq('ward_id', parsed.wardId)
  if (parsed.categoryId)
    complaintQuery = complaintQuery.eq('category_id', parsed.categoryId)
  const { data: complaintData, error: complaintError } = await complaintQuery
  assertError(complaintError)
  const complaints = z
    .array(
      z.object({
        id: uuid,
        complaint_number: z.string(),
        status: z.string(),
        category_id: uuid,
        ward_id: uuid,
        created_at: z.string(),
      }),
    )
    .parse(complaintData)
  const complaintIds = complaints.map((complaint) => complaint.id)
  const [wardsResult, categoriesResult, historiesResult, workersResult] =
    await Promise.all([
      client.from('wards').select('id, ward_number, ward_name').order('ward_number'),
      client.from('waste_categories').select('id, name'),
      complaintIds.length
        ? client
            .from('complaint_status_history')
            .select('complaint_id, new_status, changed_at')
            .in('complaint_id', complaintIds)
        : Promise.resolve({ data: [], error: null }),
      client
        .from('workers')
        .select(
          'id, employee_number, profile:profiles!workers_profile_id_fkey(full_name)',
        ),
    ])
  for (const result of [wardsResult, categoriesResult, historiesResult, workersResult])
    assertError(result.error)
  const wardList = z
    .array(z.object({ id: uuid, ward_number: z.number(), ward_name: z.string() }))
    .parse(wardsResult.data)
  const wards = new Map(
    wardList.map((ward) => [ward.id, `${ward.ward_number} · ${ward.ward_name}`]),
  )
  const categories = new Map(
    z
      .array(z.object({ id: uuid, name: z.string() }))
      .parse(categoriesResult.data)
      .map((category) => [category.id, category.name]),
  )
  const histories = z
    .array(
      z.object({ complaint_id: uuid, new_status: z.string(), changed_at: z.string() }),
    )
    .parse(historiesResult.data)
  const historiesByComplaint = new Map<string, typeof histories>()
  histories.forEach((history) =>
    historiesByComplaint.set(history.complaint_id, [
      ...(historiesByComplaint.get(history.complaint_id) ?? []),
      history,
    ]),
  )
  const complaintReport = complaints.map((complaint) => ({
    complaint: complaint.complaint_number,
    status: complaint.status,
    category: categories.get(complaint.category_id) ?? 'Unknown',
    ward: wards.get(complaint.ward_id) ?? 'Unknown',
    created: complaint.created_at,
    resolved:
      historiesByComplaint
        .get(complaint.id)
        ?.find((history) => history.new_status === 'resolved')?.changed_at ?? '',
  }))
  let taskQuery = client
    .from('collection_tasks')
    .select('id, complaint_id, worker_id, task_status, assigned_at, completed_at')
    .gte('assigned_at', `${parsed.from}T00:00:00Z`)
    .lte('assigned_at', `${parsed.to}T23:59:59Z`)
    .limit(MAX_ANALYTICS_ROWS)
  if (parsed.workerId) taskQuery = taskQuery.eq('worker_id', parsed.workerId)
  const { data: taskData, error: taskError } = await taskQuery
  assertError(taskError)
  const tasks = z
    .array(
      z.object({
        id: uuid,
        complaint_id: uuid,
        worker_id: uuid,
        task_status: z.string(),
        assigned_at: z.string(),
        completed_at: z.string().nullable(),
      }),
    )
    .parse(taskData)
  const taskIds = tasks.map((task) => task.id)
  const { data: recordData, error: recordError } = taskIds.length
    ? await client
        .from('collection_records')
        .select('task_id, waste_quantity, quantity_unit, created_at')
        .in('task_id', taskIds)
    : { data: [], error: null }
  assertError(recordError)
  const records = z
    .array(
      z.object({
        task_id: uuid,
        waste_quantity: z.coerce.number(),
        quantity_unit: z.string(),
        created_at: z.string(),
      }),
    )
    .parse(recordData)
  const recordsByTask = new Map(records.map((record) => [record.task_id, record]))
  const workerRows = z
    .array(
      z.object({
        id: uuid,
        employee_number: z.string(),
        profile: z.object({ full_name: z.string().nullable() }).nullable(),
      }),
    )
    .parse(workersResult.data)
  const workerNames = new Map(
    workerRows.map((worker) => [
      worker.id,
      worker.profile?.full_name ?? worker.employee_number,
    ]),
  )
  const pending = complaints.filter((complaint) =>
    ['submitted', 'verified', 'assigned', 'in_progress'].includes(complaint.status),
  ).length
  const resolved = complaints.filter(
    (complaint) => complaint.status === 'resolved',
  ).length
  const resolutionHours = complaintReport.flatMap((row) =>
    row.resolved
      ? [(new Date(row.resolved).getTime() - new Date(row.created).getTime()) / 3600000]
      : [],
  )
  const complaintTrendMap = new Map<string, { complaints: number; resolved: number }>()
  complaints.forEach((complaint) => {
    const period = periodFor(complaint.created_at, 'month')
    const row = complaintTrendMap.get(period) ?? { complaints: 0, resolved: 0 }
    row.complaints += 1
    if (complaint.status === 'resolved') row.resolved += 1
    complaintTrendMap.set(period, row)
  })
  const collectionTrendMap = new Map<
    string,
    { collections: number; quantityKg: number; mixedUnits: number }
  >()
  const wardMap = new Map<
    string,
    { collections: number; quantityKg: number; mixedUnits: number }
  >()
  const workerMap = new Map<
    string,
    {
      assigned: number
      completed: number
      completionHours: number[]
      collectedKg: number
    }
  >()
  tasks.forEach((task) => {
    const worker = workerMap.get(task.worker_id) ?? {
      assigned: 0,
      completed: 0,
      completionHours: [],
      collectedKg: 0,
    }
    worker.assigned += 1
    if (task.task_status === 'completed') {
      worker.completed += 1
      if (task.completed_at)
        worker.completionHours.push(
          (new Date(task.completed_at).getTime() - new Date(task.assigned_at).getTime()) /
            3600000,
        )
    }
    const record = recordsByTask.get(task.id)
    if (record) {
      const kg = quantityInKg(record.waste_quantity, record.quantity_unit)
      if (kg !== null) worker.collectedKg += kg

      const period = periodFor(record.created_at, 'week')
      const trend = collectionTrendMap.get(period) ?? {
        collections: 0,
        quantityKg: 0,
        mixedUnits: 0,
      }
      trend.collections += 1
      addQuantity(trend, record.waste_quantity, record.quantity_unit)
      collectionTrendMap.set(period, trend)
      const complaint = complaints.find((item) => item.id === task.complaint_id)
      const ward = complaint ? (wards.get(complaint.ward_id) ?? 'Unknown') : 'Unknown'
      const wardRow = wardMap.get(ward) ?? {
        collections: 0,
        quantityKg: 0,
        mixedUnits: 0,
      }
      wardRow.collections += 1
      addQuantity(wardRow, record.waste_quantity, record.quantity_unit)
      wardMap.set(ward, wardRow)
    }
    workerMap.set(task.worker_id, worker)
  })
  const categoryCounts = new Map<string, number>()
  complaints.forEach((complaint) =>
    categoryCounts.set(
      categories.get(complaint.category_id) ?? 'Unknown',
      (categoryCounts.get(categories.get(complaint.category_id) ?? 'Unknown') ?? 0) + 1,
    ),
  )

  const wardComparison: WardComparisonRow[] = wardList
    .filter((w) => !parsed.wardId || w.id === parsed.wardId)
    .map((ward) => {
      const label = `${ward.ward_number} · ${ward.ward_name}`
      const wardComplaints = complaints.filter((c) => c.ward_id === ward.id)
      const wardPending = wardComplaints.filter((c) =>
        ['submitted', 'verified', 'assigned', 'in_progress'].includes(c.status),
      ).length
      const wardResolved = wardComplaints.filter((c) => c.status === 'resolved').length
      const waste = wardMap.get(label)
      return {
        ward: label,
        wardId: ward.id,
        totalComplaints: wardComplaints.length,
        pendingComplaints: wardPending,
        resolvedComplaints: wardResolved,
        resolutionRatePercent: wardComplaints.length
          ? Math.round((wardResolved / wardComplaints.length) * 1000) / 10
          : null,
        collections: waste?.collections ?? 0,
        quantityKg: waste?.quantityKg ?? 0,
      }
    })
    .filter((row) => row.totalComplaints > 0 || row.collections > 0)

  return {
    filters: parsed,
    totals: {
      complaints: complaints.length,
      pending,
      resolved,
      tasks: tasks.length,
      completedTasks: tasks.filter((task) => task.task_status === 'completed').length,
      collectionEfficiency: tasks.length
        ? tasks.filter((task) => task.task_status === 'completed').length / tasks.length
        : null,
      averageResolutionHours: average(resolutionHours),
    },
    complaintTrend: [...complaintTrendMap.entries()].map(([period, value]) => ({
      period,
      ...value,
    })),
    collectionTrend: [...collectionTrendMap.entries()].map(([period, value]) => ({
      period,
      ...value,
    })),
    wardWaste: [...wardMap.entries()].map(([ward, value]) => ({ ward, ...value })),
    wardComparison,
    categoryDistribution: [...categoryCounts.entries()].map(([category, complaints]) => ({
      category,
      complaints,
    })),
    workerPerformance: [...workerMap.entries()].map(([workerId, value]) => ({
      worker: workerNames.get(workerId) ?? 'Unknown worker',
      assigned: value.assigned,
      completed: value.completed,
      efficiency: value.assigned ? value.completed / value.assigned : null,
      averageCompletionHours: average(value.completionHours),
      collectedKg: Math.round(value.collectedKg * 100) / 100,
    })),
    complaintReport,
    collectionReport: tasks.flatMap((task) => {
      const record = recordsByTask.get(task.id)
      return record
        ? [
            {
              task: task.id,
              worker: workerNames.get(task.worker_id) ?? 'Unknown worker',
              quantity: record.waste_quantity,
              unit: record.quantity_unit,
              completed: task.completed_at ?? '',
            },
          ]
        : []
    }),
    wardReport: wardComparison.map((row) => ({
      ward: row.ward,
      complaints: row.totalComplaints,
      resolved: row.resolvedComplaints,
      collections: row.collections,
      quantityKg: row.quantityKg,
    })),
    categoryReport: [...categoryCounts.entries()].map(([category, complaints]) => ({
      category,
      complaints,
    })),
  }
}

import { authenticate, serviceClient } from '../_shared/auth.ts'
import { errorResponse, json, preflight } from '../_shared/http.ts'

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const ctx = await authenticate(req, ['admin'])
    const client = serviceClient()

    if (!ctx.isSuperAdmin && ctx.assignedWardIds.length === 0) {
      return json({
        generatedAt: new Date().toISOString(),
        scope: 'ward_admin',
        assignedWardIds: [],
        users: { citizen: 0, worker: 0, ward_admin: 0, super_admin: 0 },
        complaints: {},
        tasks: {},
        collectionRecords: 0,
        collectionQuantities: [],
      })
    }

    let profilesQuery = client
      .from('profiles')
      .select('role, account_status, ward_id')
      .limit(10000)
    let complaintsQuery = client
      .from('complaints')
      .select('id, status, ward_id, created_at')
      .limit(10000)
    if (!ctx.isSuperAdmin) {
      profilesQuery = profilesQuery
        .in('ward_id', ctx.assignedWardIds)
        .in('role', ['citizen', 'worker'])
      complaintsQuery = complaintsQuery.in('ward_id', ctx.assignedWardIds)
    }

    const [profiles, complaints] = await Promise.all([profilesQuery, complaintsQuery])
    if (profiles.error) throw profiles.error
    if (complaints.error) throw complaints.error

    const complaintIds = (complaints.data ?? []).map((row) => row.id as string)
    let tasksData: Array<{ id: string; task_status: string; worker_id: string }> = []
    if (ctx.isSuperAdmin) {
      const res = await client
        .from('collection_tasks')
        .select('id, task_status, worker_id')
        .limit(10000)
      if (res.error) throw res.error
      tasksData = res.data ?? []
    } else if (complaintIds.length > 0) {
      const res = await client
        .from('collection_tasks')
        .select('id, task_status, worker_id')
        .in('complaint_id', complaintIds)
        .limit(10000)
      if (res.error) throw res.error
      tasksData = res.data ?? []
    }

    const taskIds = tasksData.map((row) => row.id)
    let recordsData: Array<{ waste_quantity: number; quantity_unit: string }> = []
    if (ctx.isSuperAdmin) {
      const res = await client
        .from('collection_records')
        .select('waste_quantity, quantity_unit')
        .limit(10000)
      if (res.error) throw res.error
      recordsData = res.data ?? []
    } else if (taskIds.length > 0) {
      const res = await client
        .from('collection_records')
        .select('waste_quantity, quantity_unit')
        .in('task_id', taskIds)
        .limit(10000)
      if (res.error) throw res.error
      recordsData = res.data ?? []
    }

    const roleCounts = { citizen: 0, worker: 0, ward_admin: 0, super_admin: 0, admin: 0 }
    for (const row of profiles.data ?? []) {
      const r = row.role as keyof typeof roleCounts
      if (r in roleCounts) roleCounts[r] += 1
    }
    const statusCounts: Record<string, number> = {}
    for (const row of complaints.data ?? []) {
      statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1
    }
    const taskCounts: Record<string, number> = {}
    for (const row of tasksData) {
      taskCounts[row.task_status] = (taskCounts[row.task_status] ?? 0) + 1
    }
    return json({
      generatedAt: new Date().toISOString(),
      scope: ctx.isSuperAdmin ? 'super_admin' : 'ward_admin',
      assignedWardIds: ctx.assignedWardIds,
      users: roleCounts,
      complaints: statusCounts,
      tasks: taskCounts,
      collectionRecords: recordsData.length,
      collectionQuantities: recordsData,
    })
  } catch (error) {
    return errorResponse(error)
  }
})

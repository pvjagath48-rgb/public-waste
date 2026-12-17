import { z } from 'npm:zod@4.6.7'
import { authenticate } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.object({
  complaintId: z.string().uuid(),
  workerId: z.string().uuid(),
  reason: z.string().max(1000).optional().default(''),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  reassign: z.boolean().optional().default(false),
})

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const ctx = await authenticate(req, ['admin'])
    const input = await readJson(req, schema)
    if (input.reassign) {
      if (!input.reason.trim()) {
        throw new Error('A reassignment reason is required.')
      }
      const { data, error } = await ctx.client.rpc('pwm_admin_reassign_complaint', {
        target_complaint_id: input.complaintId,
        next_worker_id: input.workerId,
        reassign_reason: input.reason.trim(),
        next_due_at: input.dueAt ?? null,
      })
      if (error) throw error
      return json({ taskId: data, complaintId: input.complaintId, reassigned: true }, 200)
    }

    const { data, error } = await ctx.client.rpc('pwm_admin_assign_complaint', {
      target_complaint_id: input.complaintId,
      target_worker_id: input.workerId,
      assignment_reason: input.reason.trim() || null,
      target_due_at: input.dueAt ?? null,
    })
    if (error) throw error
    return json({ taskId: data, complaintId: input.complaintId }, 201)
  } catch (error) {
    return errorResponse(error)
  }
})

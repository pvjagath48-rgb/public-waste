import { z } from 'npm:zod@4.6.7'
import { authenticate } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.object({
  complaintId: z.string().uuid(),
  status: z.enum(['under_review', 'verified', 'rejected', 'resolved', 'reopened']),
  reason: z.string().max(1000).optional().default(''),
})

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const input = await readJson(req, schema)
    if (input.status === 'reopened') {
      const ctx = await authenticate(req, ['admin', 'citizen'])
      if (!input.reason.trim()) throw new Error('A reason is required to reopen.')
      const { error } = await ctx.client.rpc('pwm_reopen_complaint', {
        target_complaint_id: input.complaintId,
        reopen_reason: input.reason.trim(),
      })
      if (error) throw error
      return json({ complaintId: input.complaintId, status: input.status })
    }

    const ctx = await authenticate(req, ['admin'])
    if (input.status === 'under_review') {
      const { error } = await ctx.client.rpc('pwm_admin_mark_under_review', {
        target_complaint_id: input.complaintId,
        review_note: input.reason.trim() || null,
      })
      if (error) throw error
    } else if (input.status === 'verified' || input.status === 'rejected') {
      if (input.status === 'rejected' && !input.reason.trim()) {
        throw new Error('A rejection reason is required.')
      }
      const { error } = await ctx.client.rpc('pwm_admin_review_complaint', {
        target_complaint_id: input.complaintId,
        approve: input.status === 'verified',
        review_reason: input.reason.trim() || null,
      })
      if (error) throw error
    } else {
      const { error } = await ctx.client.rpc('pwm_admin_resolve_complaint', {
        target_complaint_id: input.complaintId,
        resolution_reason: input.reason.trim(),
      })
      if (error) throw error
    }

    return json({ complaintId: input.complaintId, status: input.status })
  } catch (error) {
    return errorResponse(error)
  }
})

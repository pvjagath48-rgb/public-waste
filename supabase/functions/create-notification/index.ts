import { z } from 'npm:zod@4.6.7'
import { authenticate, serviceClient } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.object({
  userId: z.string().uuid(),
  title: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(2000),
  type: z.enum([
    'complaint_update',
    'task_assignment',
    'schedule_update',
    'system',
    'duplicate_alert',
    'smart_bin_alert',
  ]),
})

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const ctx = await authenticate(req, ['admin'])
    const input = await readJson(req, schema)
    const client = serviceClient()

    if (!ctx.isSuperAdmin) {
      const { data: targetProfile, error: targetError } = await ctx.client
        .from('profiles')
        .select('id, ward_id')
        .eq('id', input.userId)
        .maybeSingle()
      if (targetError) throw targetError
      if (
        !targetProfile ||
        !targetProfile.ward_id ||
        !ctx.assignedWardIds.includes(targetProfile.ward_id as string)
      ) {
        throw new Error(
          'This role is not authorized to notify users outside assigned wards.',
        )
      }
    }

    const { data, error } = await client
      .from('notifications')
      .insert({
        user_id: input.userId,
        title: input.title,
        message: input.message,
        notification_type: input.type,
      })
      .select('id, created_at')
      .single()
    if (error) throw error
    return json(data, 201)
  } catch (error) {
    return errorResponse(error)
  }
})

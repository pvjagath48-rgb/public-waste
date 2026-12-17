import { z } from 'npm:zod@4.6.7'
import { authenticate } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('set_role'),
    profileId: z.string().uuid(),
    role: z.enum(['citizen', 'ward_admin', 'super_admin']),
  }),
  z.object({
    action: z.literal('assign_ward'),
    profileId: z.string().uuid(),
    wardId: z.string().uuid(),
    assign: z.boolean().default(true),
  }),
])

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const ctx = await authenticate(req, ['super_admin', 'admin'])
    if (!ctx.isSuperAdmin) {
      throw new Error('Only a Super Admin can manage ward administrator permissions.')
    }
    const input = await readJson(req, schema)
    if (input.action === 'set_role') {
      const { error } = await ctx.client.rpc('pwm_super_admin_set_role', {
        target_profile_id: input.profileId,
        target_role: input.role,
      })
      if (error) throw error
      return json({ profileId: input.profileId, role: input.role })
    }
    const { error } = await ctx.client.rpc('pwm_super_admin_assign_ward_admin', {
      target_profile_id: input.profileId,
      target_ward_id: input.wardId,
      assign: input.assign,
    })
    if (error) throw error
    return json({
      profileId: input.profileId,
      wardId: input.wardId,
      assign: input.assign,
    })
  } catch (error) {
    return errorResponse(error)
  }
})

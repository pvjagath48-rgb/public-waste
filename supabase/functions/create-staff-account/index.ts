import { z } from 'npm:zod@4.6.7'
import { authenticate, serviceClient } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.discriminatedUnion('targetRole', [
  z.object({
    targetRole: z.literal('ward_admin'),
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(320),
    phone: z.string().trim().min(7).max(32),
    address: z.string().trim().min(3).max(500),
    password: z.string().min(8).max(72),
    wardId: z.string().uuid(),
  }),
  z.object({
    targetRole: z.literal('worker'),
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(320),
    phone: z.string().trim().min(7).max(32),
    address: z.string().trim().min(3).max(500),
    password: z.string().min(8).max(72),
    wardId: z.string().uuid(),
    employeeNumber: z.string().trim().min(1).max(64),
  }),
])

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors

  try {
    const ctx = await authenticate(req, ['super_admin', 'ward_admin', 'admin'])
    const input = await readJson(req, schema)
    const normalizedEmail = input.email.trim().toLowerCase()

    if (input.targetRole === 'ward_admin' && !ctx.isSuperAdmin) {
      throw new Error('Only a Super Admin can create Ward Admin accounts.')
    }

    if (
      input.targetRole === 'worker' &&
      !ctx.isSuperAdmin &&
      !ctx.assignedWardIds.includes(input.wardId)
    ) {
      throw new Error(
        'Ward Admins can only create worker credentials for their assigned wards.',
      )
    }

    const service = serviceClient()

    const { data: wardRow, error: wardError } = await service
      .from('wards')
      .select('id, ward_number, ward_name')
      .eq('id', input.wardId)
      .maybeSingle()
    if (wardError) throw wardError
    if (!wardRow) throw new Error('Assigned ward not found.')

    if (input.targetRole === 'worker') {
      const { data: existingEmp, error: empErr } = await service
        .from('workers')
        .select('id')
        .ilike('employee_number', input.employeeNumber)
        .maybeSingle()
      if (empErr) throw empErr
      if (existingEmp) {
        throw new Error('Duplicate employee number already exists.')
      }
    }

    const { data: createdUserData, error: createUserError } =
      await service.auth.admin.createUser({
        email: normalizedEmail,
        password: input.password,
        email_confirm: true,
        user_metadata: {
          full_name: input.fullName,
          phone: input.phone,
          address: input.address,
          ward_id: input.wardId,
        },
      })

    if (createUserError || !createdUserData.user) {
      throw createUserError ?? new Error('Unable to create user credentials.')
    }

    const createdUserId = createdUserData.user.id

    try {
      const { error: profileUpsertError } = await service.from('profiles').upsert(
        {
          id: createdUserId,
          email: normalizedEmail,
          full_name: input.fullName,
          phone: input.phone,
          address: input.address,
          ward_id: input.wardId,
          role: input.targetRole,
          account_status: 'active',
        },
        { onConflict: 'id' },
      )
      if (profileUpsertError) throw profileUpsertError

      if (input.targetRole === 'ward_admin') {
        const { error: wardAdminError } = await service.from('ward_admins').upsert(
          {
            ward_id: input.wardId,
            profile_id: createdUserId,
            assigned_by: ctx.profileId,
          },
          { onConflict: 'ward_id,profile_id' },
        )
        if (wardAdminError) throw wardAdminError

        await service.from('notifications').insert({
          user_id: createdUserId,
          title: 'Ward Admin account ready',
          message: `Your Ward Administrator portal access is active for Ward ${wardRow.ward_number} · ${wardRow.ward_name}.`,
          notification_type: 'system',
        })

        await service.from('activity_logs').insert({
          actor_id: ctx.profileId,
          action: 'ward_admin_account_created',
          entity_type: 'ward_admin',
          entity_id: createdUserId,
          metadata: { ward_id: input.wardId, email: normalizedEmail },
        })

        return json(
          {
            profileId: createdUserId,
            email: normalizedEmail,
            role: 'ward_admin',
            wardId: input.wardId,
          },
          201,
        )
      }

      const { data: workerRow, error: workerError } = await service
        .from('workers')
        .insert({
          profile_id: createdUserId,
          employee_number: input.employeeNumber,
          ward_id: input.wardId,
          availability_status: 'available',
        })
        .select('id')
        .single()
      if (workerError) throw workerError

      await service.from('notifications').insert({
        user_id: createdUserId,
        title: 'Field worker account ready',
        message: `Your Field Worker account (${input.employeeNumber}) is ready for Ward ${wardRow.ward_number} · ${wardRow.ward_name}.`,
        notification_type: 'task_assignment',
      })

      await service.from('activity_logs').insert({
        actor_id: ctx.profileId,
        action: 'worker_account_created',
        entity_type: 'worker',
        entity_id: workerRow.id,
        metadata: {
          profile_id: createdUserId,
          ward_id: input.wardId,
          employee_number: input.employeeNumber,
        },
      })

      return json(
        {
          profileId: createdUserId,
          workerId: workerRow.id,
          email: normalizedEmail,
          role: 'worker',
          wardId: input.wardId,
        },
        201,
      )
    } catch (provisioningError) {
      await service.auth.admin.deleteUser(createdUserId).catch(() => null)
      throw provisioningError
    }
  } catch (error) {
    return errorResponse(error)
  }
})

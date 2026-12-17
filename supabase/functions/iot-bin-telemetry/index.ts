import { z } from 'npm:zod@4.6.7'
import { authenticate, serviceClient, type AuthContext } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z.object({
  binCode: z.string().trim().min(2).max(64),
  deviceId: z.string().trim().min(3).max(160).optional(),
  fillLevelPercent: z.number().min(0).max(100),
  batteryPercent: z.number().min(0).max(100).nullable().optional(),
  temperatureC: z.number().min(-40).max(120).nullable().optional(),
  sensorStatus: z.enum(['online', 'offline', 'maintenance']).default('online'),
  rawPayload: z.record(z.string(), z.unknown()).optional(),
})

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const input = await readJson(req, schema)
    const deviceKey = req.headers.get('x-iot-device-key')?.trim()
    const configuredSecret = Deno.env.get('IOT_INGEST_SECRET')?.trim()

    let authorizedViaDeviceKey = false
    let ctx: AuthContext | null = null
    if (deviceKey && configuredSecret && deviceKey === configuredSecret) {
      authorizedViaDeviceKey = true
    } else {
      ctx = await authenticate(req, ['admin'])
    }

    const client = serviceClient()
    const { data: bin, error: binError } = await client
      .from('smart_bins')
      .select('id, bin_code, device_id, ward_id, location_name')
      .eq(input.deviceId ? 'device_id' : 'bin_code', input.deviceId ?? input.binCode)
      .maybeSingle()

    if (binError) throw binError
    if (!bin) throw new Error('Smart bin not found.')
    if (input.deviceId && bin.device_id !== input.deviceId) {
      throw new Error('Gateway device identity does not match the registered bin.')
    }

    if (!authorizedViaDeviceKey && ctx) {
      if (!ctx.isSuperAdmin && !ctx.assignedWardIds.includes(bin.ward_id as string)) {
        throw new Error(
          'You are not authorized to record telemetry for bins in this ward.',
        )
      }
    }

    const { error: updateError } = await client
      .from('smart_bins')
      .update({
        fill_level_percent: input.fillLevelPercent,
        battery_percent: input.batteryPercent ?? null,
        sensor_status: input.sensorStatus,
        last_telemetry_at: new Date().toISOString(),
      })
      .eq('id', bin.id)
    if (updateError) throw updateError

    const { error: telemetryError } = await client.from('smart_bin_telemetry').insert({
      bin_id: bin.id,
      fill_level_percent: input.fillLevelPercent,
      battery_percent: input.batteryPercent ?? null,
      temperature_c: input.temperatureC ?? null,
      raw_payload: {
        ...(input.rawPayload ?? {}),
        authMode: authorizedViaDeviceKey ? 'iot_device_key' : 'admin_session',
      },
    })
    if (telemetryError) throw telemetryError

    if (input.fillLevelPercent >= 85) {
      const { data: wardAdmins } = await client
        .from('ward_admins')
        .select('profile_id')
        .eq('ward_id', bin.ward_id)
      const { data: superAdmins } = await client
        .from('profiles')
        .select('id')
        .in('role', ['super_admin', 'admin'])
        .eq('account_status', 'active')

      const recipientIds = new Set<string>([
        ...(wardAdmins ?? []).map((w) => w.profile_id as string),
        ...(superAdmins ?? []).map((s) => s.id as string),
      ])
      if (recipientIds.size > 0) {
        await client.from('notifications').insert(
          [...recipientIds].map((userId) => ({
            user_id: userId,
            title: 'Smart bin overflow alert',
            message: `Bin ${bin.bin_code} (${bin.location_name}) reached ${Math.round(input.fillLevelPercent)}% capacity.`,
            notification_type: 'smart_bin_alert',
          })),
        )
      }
    }

    return json({
      binId: bin.id,
      binCode: bin.bin_code,
      fillLevelPercent: input.fillLevelPercent,
      recordedAt: new Date().toISOString(),
    })
  } catch (error) {
    return errorResponse(error)
  }
})

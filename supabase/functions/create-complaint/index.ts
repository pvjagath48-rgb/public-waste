import { z } from 'npm:zod@4.6.7'
import { authenticate } from '../_shared/auth.ts'
import { errorResponse, json, preflight, readJson } from '../_shared/http.ts'

const schema = z
  .object({
    categoryId: z.string().uuid(),
    wardId: z.string().uuid(),
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(10).max(5000),
    address: z.string().trim().min(3).max(500),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    locationAccuracyM: z.number().min(0).max(100000).nullable().optional(),
    wardMatchMethod: z
      .enum(['gps_boundary', 'manual', 'profile_default', 'qr_bin', 'admin_verified'])
      .optional(),
    aiSuggestedCategory: z.string().max(120).nullable().optional(),
    aiConfidence: z.number().min(0).max(1).nullable().optional(),
    aiWasteTags: z.array(z.string().max(64)).max(12).nullable().optional(),
    duplicateOfComplaintId: z.string().uuid().nullable().optional(),
    qrBinId: z.string().uuid().nullable().optional(),
    sourceChannel: z.enum(['web', 'qr', 'pwa', 'mobile']).optional(),
  })
  .refine(
    (v) => (v.latitude === null) === (v.longitude === null),
    'Both coordinates must be supplied together.',
  )

Deno.serve(async (req) => {
  const cors = preflight(req)
  if (cors) return cors
  try {
    const ctx = await authenticate(req, ['citizen'])
    const input = await readJson(req, schema)
    const { data, error } = await ctx.client
      .from('complaints')
      .insert({
        citizen_id: ctx.profileId,
        category_id: input.categoryId,
        ward_id: input.wardId,
        title: input.title,
        description: input.description,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        location_accuracy_m: input.locationAccuracyM ?? null,
        ward_match_method: input.wardMatchMethod ?? 'profile_default',
        ai_suggested_category: input.aiSuggestedCategory ?? null,
        ai_confidence: input.aiConfidence ?? null,
        ai_waste_tags: input.aiWasteTags ?? null,
        duplicate_of_complaint_id: input.duplicateOfComplaintId ?? null,
        qr_bin_id: input.qrBinId ?? null,
        source_channel: input.sourceChannel ?? 'web',
      })
      .select(
        'id, complaint_number, ward_id, ward_verified, ward_match_method, status, created_at',
      )
      .single()
    if (error) throw error
    return json(data, 201)
  } catch (error) {
    return errorResponse(error)
  }
})

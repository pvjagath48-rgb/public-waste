import { z } from 'zod'
import { canAdminAccessWard } from './rbac.ts'
import type { UserRole } from '../types/waste.ts'

export const PROFILE_AVATARS_BUCKET = 'profile-avatars'
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024

export const allowedAvatarMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

export const citizenPhoneSchema = z
  .string()
  .trim()
  .min(7, 'Enter a valid mobile number.')
  .max(32, 'Mobile number must be 32 characters or fewer.')
  .regex(/^\+?[0-9\s().-]+$/, 'Use digits and standard phone punctuation only.')

export const avatarFileSchema = z
  .instanceof(File)
  .refine(
    (file) => file.size > 0 && file.size <= MAX_AVATAR_BYTES,
    'Profile photograph must be 5 MiB or smaller.',
  )
  .refine(
    (file) => allowedAvatarMimeTypes.has(file.type),
    'Use a JPEG, PNG, WebP, HEIC, or HEIF photograph.',
  )

export const citizenRegistrationSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name.').max(160),
    email: z.string().trim().email('Enter a valid email address.').max(320),
    phone: citizenPhoneSchema,
    wardId: z.string().optional(),
    address: z.string().trim().min(3, 'Enter your residential address.').max(500),
    password: z
      .string()
      .min(8, 'Use at least 8 characters.')
      .max(72, 'Password must be 72 characters or fewer.'),
    confirmPassword: z.string().min(1, 'Confirm your password.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })

export const citizenProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(160),
  phone: citizenPhoneSchema,
  address: z.string().trim().min(3, 'Enter your residential address.').max(500),
  wardId: z.string().optional(),
})

export const citizenPasswordChangeSchema = z
  .object({
    password: z
      .string()
      .min(8, 'Use at least 8 characters.')
      .max(72, 'Password must be 72 characters or fewer.'),
    confirmPassword: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })

export function evaluateCitizenWardChange(input: {
  currentWardId: string | null
  wardVerified: boolean
  targetWardId: string
  gpsMatchedWardId?: string | null
}): { allowed: boolean; nextVerified: boolean; reason?: string } {
  if (!input.targetWardId) {
    return { allowed: false, nextVerified: false, reason: 'Select a valid ward.' }
  }
  if (input.currentWardId === input.targetWardId) {
    return {
      allowed: true,
      nextVerified: input.wardVerified || input.gpsMatchedWardId === input.targetWardId,
    }
  }
  if (input.wardVerified && input.gpsMatchedWardId !== input.targetWardId) {
    return {
      allowed: false,
      nextVerified: true,
      reason:
        'Your residential ward is already verified. Contact a municipality administrator for a ward correction or verify with live GPS inside the new ward boundary.',
    }
  }
  return {
    allowed: true,
    nextVerified: input.gpsMatchedWardId === input.targetWardId,
  }
}

export function canAccessCitizenPrivateRecord(
  requester: {
    id: string
    role: UserRole
    account_status: 'active' | 'suspended' | 'disabled'
    assigned_ward_ids?: string[]
  },
  targetCitizen: { id: string; ward_id: string | null },
): boolean {
  if (requester.account_status !== 'active') return false
  if (requester.id === targetCitizen.id) return true
  if (requester.role === 'super_admin' || requester.role === 'admin') return true
  if (requester.role === 'ward_admin') {
    return canAdminAccessWard(
      requester.role,
      requester.assigned_ward_ids ?? [],
      targetCitizen.ward_id,
    )
  }
  return false
}

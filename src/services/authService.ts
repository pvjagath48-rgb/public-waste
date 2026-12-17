import type { Session, User } from '@supabase/supabase-js'
import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase.ts'
import { stopActiveWorkerLocationTracking } from './gpsService.ts'
import { type UserRole } from '../types/waste.ts'
import { getDashboardPath } from '../utils/rbac.ts'

export { getDashboardPath }

export interface SignUpResult {
  user: User | null
  session: Session | null
}

export interface RegistrationDetails {
  fullName: string
  email: string
  phone: string
  password: string
  address: string
  wardId?: string | null
  homeLatitude?: number | null
  homeLongitude?: number | null
  homeAccuracyMeters?: number | null
}

export interface UserProfile {
  id: string
  full_name: string | null
  email: string
  phone: string | null
  address: string | null
  ward_id: string | null
  avatar_path?: string | null
  home_latitude?: number | null
  home_longitude?: number | null
  home_accuracy_m?: number | null
  ward_verified?: boolean
  role: UserRole
  account_status: 'active' | 'suspended' | 'disabled'
  created_at: string
  assigned_ward_ids?: string[]
}

export interface RegistrationWard {
  id: string
  ward_number: number
  ward_name: string
}

const userProfileSchema = z.object({
  id: z.string().uuid(),
  full_name: z.string().nullable(),
  email: z.string().email(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  ward_id: z.string().uuid().nullable(),
  avatar_path: z.string().nullable().optional().default(null),
  home_latitude: z.number().nullable().optional().default(null),
  home_longitude: z.number().nullable().optional().default(null),
  home_accuracy_m: z.number().nullable().optional().default(null),
  ward_verified: z.boolean().optional().default(false),
  role: z.enum(['citizen', 'worker', 'ward_admin', 'super_admin', 'admin']),
  account_status: z.enum(['active', 'suspended', 'disabled']),
  created_at: z.string(),
})

const registrationWardSchema = z.object({
  id: z.string().uuid(),
  ward_number: z.number().int().positive(),
  ward_name: z.string(),
})

function getEmailRedirectUrl(path: string): string {
  return new URL(path, window.location.origin).toString()
}

export async function signInWithPassword(email: string, password: string): Promise<User> {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email,
    password,
  })

  if (error) throw error
  if (!data.user) {
    throw new Error('Supabase did not return an authenticated user.')
  }

  return data.user
}

export async function signUpWithPassword(
  details: RegistrationDetails,
): Promise<SignUpResult> {
  const metadata: Record<string, string> = {
    full_name: details.fullName,
    phone: details.phone,
    address: details.address,
  }
  if (details.wardId) {
    metadata.ward_id = details.wardId
  }
  if (
    details.homeLatitude != null &&
    details.homeLongitude != null &&
    Number.isFinite(details.homeLatitude) &&
    Number.isFinite(details.homeLongitude)
  ) {
    metadata.home_latitude = String(details.homeLatitude)
    metadata.home_longitude = String(details.homeLongitude)
    if (details.homeAccuracyMeters != null) {
      metadata.home_accuracy_m = String(Math.round(details.homeAccuracyMeters))
    }
  }

  const { data, error } = await getSupabaseClient().auth.signUp({
    email: details.email,
    password: details.password,
    options: {
      emailRedirectTo: getEmailRedirectUrl('/login/citizen'),
      data: metadata,
    },
  })

  if (error) throw error

  return {
    user: data.user,
    session: data.session,
  }
}

export async function getOwnProfile(userId: string): Promise<UserProfile> {
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('profiles')
    .select(
      'id, full_name, email, phone, address, ward_id, avatar_path, home_latitude, home_longitude, home_accuracy_m, ward_verified, role, account_status, created_at',
    )
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) {
    throw new Error(
      'Your account profile is not available yet. If you just registered, verify your email and try signing in again.',
    )
  }

  const parsed = userProfileSchema.parse(data)
  if (parsed.role === 'ward_admin') {
    const { data: wardAdminRows, error: wardError } = await client
      .from('ward_admins')
      .select('ward_id')
      .eq('profile_id', parsed.id)
    if (wardError) throw wardError
    return {
      ...parsed,
      assigned_ward_ids: z
        .array(z.object({ ward_id: z.string().uuid() }))
        .parse(wardAdminRows ?? [])
        .map((row) => row.ward_id),
    }
  }

  return parsed
}

export async function getRegistrationWards(): Promise<RegistrationWard[]> {
  const { data, error } = await getSupabaseClient()
    .from('wards')
    .select('id, ward_number, ward_name')
    .eq('is_active', true)
    .order('ward_number', { ascending: true })

  if (error) throw error

  return z.array(registrationWardSchema).parse(data)
}

export async function sendPasswordResetEmail(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, {
    redirectTo: getEmailRedirectUrl('/reset-password'),
  })

  if (error) throw error
}

export async function resendSignupConfirmation(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: getEmailRedirectUrl('/login/citizen'),
    },
  })

  if (error) throw error
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.updateUser({ password })
  if (error) throw error
}

export async function signOut(): Promise<void> {
  await stopActiveWorkerLocationTracking().catch(() => null)
  const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function getCurrentSession(): Promise<Session | null> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error

  return data.session
}

export function subscribeToAuthChanges(
  callback: (session: Session | null) => void,
): () => void {
  const {
    data: { subscription },
  } = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
    callback(session)
  })

  return () => subscription.unsubscribe()
}

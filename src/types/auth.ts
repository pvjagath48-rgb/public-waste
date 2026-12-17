import type { UserRole } from './waste.ts'

export type LoginPortal = 'admin' | 'citizen' | 'worker'

export type AccountStatus = 'active' | 'suspended' | 'disabled'

export interface RegistrationWard {
  id: string
  ward_number: number
  ward_name: string
}

export interface UserProfileSummary {
  id: string
  full_name: string | null
  email: string
  phone: string | null
  address: string | null
  ward_id: string | null
  role: UserRole
  account_status: AccountStatus
  created_at: string
  assigned_ward_ids?: string[]
}

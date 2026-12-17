import { isAdminRole, isSuperAdminRole, type UserRole } from '../types/waste.ts'

export type LoginPortal = 'admin' | 'citizen' | 'worker'

export interface PortalCardDescriptor {
  portal: LoginPortal
  label: string
  eyebrow: string
  title: string
  badge: string
  description: string
  notice: string
  highlights: string[]
  path: `/login/${LoginPortal}`
  ctaLabel: string
}

export const PORTAL_CARDS: Record<LoginPortal, PortalCardDescriptor> = {
  admin: {
    portal: 'admin',
    label: 'Admin Login',
    eyebrow: 'ADMIN PORTAL · SUPER & WARD ADMIN',
    title: 'Administrator Portal',
    badge: 'Super Admin & Ward Admin',
    description:
      'Authorized municipal governance portal. Automatically directs active Super Admins and Ward Admins according to database permissions.',
    notice:
      'Restricted to active Super Admin and Ward Admin accounts. Ward Admins are strictly scoped to their assigned wards.',
    highlights: [
      'Super Admin: all wards, Ward Admin accounts, workers & settings',
      'Ward Admin: assigned ward complaints, local workers & schedules',
      'Database-verified role and RLS ward isolation',
    ],
    path: '/login/admin',
    ctaLabel: 'Open Admin Login',
  },
  citizen: {
    portal: 'citizen',
    label: 'Citizen Login',
    eyebrow: 'CITIZEN PORTAL',
    title: 'Citizen Portal',
    badge: 'Residents & Community',
    description:
      'Self-service portal for residents to register, confirm email, capture GPS waste complaints, view schedules, and rate cleanups.',
    notice: 'Sign in with your Citizen credentials or create a new residential account.',
    highlights: [
      'Public registration with optional residential ward',
      'Own complaint tracking, photo upload & GPS pin verification',
      'Email verification and password reset support',
    ],
    path: '/login/citizen',
    ctaLabel: 'Open Citizen Login',
  },
  worker: {
    portal: 'worker',
    label: 'Worker Login',
    eyebrow: 'FIELD WORKER PORTAL',
    title: 'Field Worker Portal',
    badge: 'Admin-Provisioned Crew',
    description:
      'Dedicated field operations portal using administrator-created credentials to inspect assigned ward details and complete tasks.',
    notice:
      'Worker credentials are created and provisioned by municipal administrators. Public self-signup is disabled.',
    highlights: [
      'Sign in with administrator-created credentials',
      'View assigned ward boundaries & active collection tasks',
      'Consent-gated GPS tracking and before/after proof',
    ],
    path: '/login/worker',
    ctaLabel: 'Open Worker Login',
  },
}

export function getDashboardPath(role: UserRole): string {
  if (isAdminRole(role)) return '/admin/dashboard'
  return `/${role}/dashboard`
}

export function matchesPortal(portal: LoginPortal, role: UserRole): boolean {
  if (portal === 'admin') return isAdminRole(role)
  if (portal === 'citizen') return role === 'citizen'
  return role === 'worker'
}

export function getPortalHintForPath(pathname: string): `/login/${LoginPortal}` {
  if (pathname.startsWith('/worker')) return '/login/worker'
  if (pathname.startsWith('/citizen')) return '/login/citizen'
  return '/login/admin'
}

export function getPostLoginPath(
  from: { pathname?: string; search?: string } | undefined,
  role: UserRole,
): string {
  const expectedPrefix = isAdminRole(role) ? '/admin/' : `/${role}/`
  if (from?.pathname?.startsWith(expectedPrefix)) {
    return `${from.pathname}${from.search ?? ''}`
  }
  return getDashboardPath(role)
}

export interface RouteAccessDecision {
  allowed: boolean
  reason: 'ok' | 'unauthenticated' | 'missing_profile' | 'inactive' | 'unauthorized_role'
  redirectTo: string | null
}

export function evaluateRouteAccess(params: {
  allowedRoles: UserRole[]
  sessionPresent: boolean
  profile: {
    role: UserRole
    account_status: 'active' | 'suspended' | 'disabled'
  } | null
  pathname: string
}): RouteAccessDecision {
  if (!params.sessionPresent) {
    return {
      allowed: false,
      reason: 'unauthenticated',
      redirectTo: getPortalHintForPath(params.pathname),
    }
  }
  if (!params.profile) {
    return {
      allowed: false,
      reason: 'missing_profile',
      redirectTo: '/login',
    }
  }
  if (params.profile.account_status !== 'active') {
    return {
      allowed: false,
      reason: 'inactive',
      redirectTo: null,
    }
  }
  if (!params.allowedRoles.includes(params.profile.role)) {
    return {
      allowed: false,
      reason: 'unauthorized_role',
      redirectTo: getDashboardPath(params.profile.role),
    }
  }
  return {
    allowed: true,
    reason: 'ok',
    redirectTo: null,
  }
}

export interface RoleCapabilities {
  canManageAllWards: boolean
  canManageGlobalSettings: boolean
  canManageWardAdminAccounts: boolean
  canRegisterWorkers: boolean
  canManageAssignedWardComplaints: boolean
  canSubmitCitizenComplaint: boolean
  canExecuteWorkerTasks: boolean
  scopedWardIds: string[] | 'all' | 'none'
}

export function getRoleCapabilities(
  role: UserRole,
  assignedWardIds: string[] = [],
  citizenOrWorkerWardId?: string | null,
): RoleCapabilities {
  if (isSuperAdminRole(role)) {
    return {
      canManageAllWards: true,
      canManageGlobalSettings: true,
      canManageWardAdminAccounts: true,
      canRegisterWorkers: true,
      canManageAssignedWardComplaints: true,
      canSubmitCitizenComplaint: false,
      canExecuteWorkerTasks: false,
      scopedWardIds: 'all',
    }
  }
  if (role === 'ward_admin') {
    return {
      canManageAllWards: false,
      canManageGlobalSettings: false,
      canManageWardAdminAccounts: false,
      canRegisterWorkers: assignedWardIds.length > 0,
      canManageAssignedWardComplaints: assignedWardIds.length > 0,
      canSubmitCitizenComplaint: false,
      canExecuteWorkerTasks: false,
      scopedWardIds: assignedWardIds,
    }
  }
  if (role === 'worker') {
    return {
      canManageAllWards: false,
      canManageGlobalSettings: false,
      canManageWardAdminAccounts: false,
      canRegisterWorkers: false,
      canManageAssignedWardComplaints: false,
      canSubmitCitizenComplaint: false,
      canExecuteWorkerTasks: true,
      scopedWardIds: citizenOrWorkerWardId ? [citizenOrWorkerWardId] : 'none',
    }
  }
  return {
    canManageAllWards: false,
    canManageGlobalSettings: false,
    canManageWardAdminAccounts: false,
    canRegisterWorkers: false,
    canManageAssignedWardComplaints: false,
    canSubmitCitizenComplaint: true,
    canExecuteWorkerTasks: false,
    scopedWardIds: citizenOrWorkerWardId ? [citizenOrWorkerWardId] : 'none',
  }
}

export function canAdminAccessWard(
  role: UserRole,
  assignedWardIds: string[],
  targetWardId: string | null | undefined,
): boolean {
  if (!isAdminRole(role)) return false
  if (isSuperAdminRole(role)) return true
  if (!targetWardId) return false
  return assignedWardIds.includes(targetWardId)
}

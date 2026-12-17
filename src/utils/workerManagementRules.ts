import { z } from 'zod'
import { isSuperAdminRole, type UserRole } from '../types/waste.ts'

export const workerAvailabilityValues = ['available', 'unavailable', 'on_leave'] as const
export type WorkerAvailabilityStatus = (typeof workerAvailabilityValues)[number]

export const workerEditSchema = z.object({
  workerId: z.string().uuid('Valid worker identifier is required.'),
  fullName: z
    .string()
    .trim()
    .min(2, 'Enter the worker full name (at least 2 characters).')
    .max(160),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(500),
  employeeNumber: z
    .string()
    .trim()
    .min(1, 'Employee number is required.')
    .max(64, 'Employee number cannot exceed 64 characters.'),
  availabilityStatus: z.enum(workerAvailabilityValues),
})

export function computeWorkerCompletionRate(
  activeTasks: number,
  completedTasks: number,
): number | null {
  const safeActive = Math.max(0, activeTasks)
  const safeCompleted = Math.max(0, completedTasks)
  const total = safeActive + safeCompleted
  if (total === 0) return null
  return Math.round((safeCompleted / total) * 100)
}

export function computeWorkerPerformanceSummary(
  workers: ReadonlyArray<{
    availability_status: string
    active_tasks: number
    completed_tasks: number
    profile: { account_status: string }
  }>,
) {
  let availableWorkers = 0
  let onLeaveWorkers = 0
  let suspendedWorkers = 0
  let assignedTasksTotal = 0
  let completedTasksTotal = 0

  for (const w of workers) {
    if (w.profile.account_status !== 'active') {
      suspendedWorkers += 1
    } else if (w.availability_status === 'available') {
      availableWorkers += 1
    } else if (w.availability_status === 'on_leave') {
      onLeaveWorkers += 1
    }
    assignedTasksTotal += Math.max(0, w.active_tasks)
    completedTasksTotal += Math.max(0, w.completed_tasks)
  }

  return {
    totalWorkers: workers.length,
    availableWorkers,
    onLeaveWorkers,
    suspendedWorkers,
    assignedTasksTotal,
    completedTasksTotal,
    overallCompletionRate: computeWorkerCompletionRate(
      assignedTasksTotal,
      completedTasksTotal,
    ),
  }
}

export function canAdminManageWorkerAccount(
  actorRole: UserRole | null | undefined,
  assignedWardIds: readonly string[],
  workerWardId: string | null,
): boolean {
  if (isSuperAdminRole(actorRole)) return true
  if (actorRole === 'ward_admin') {
    return Boolean(workerWardId && assignedWardIds.includes(workerWardId))
  }
  return false
}

export function canAdminReassignWorkerWard(
  actorRole: UserRole | null | undefined,
  assignedWardIds: readonly string[],
  currentWardId: string | null,
  targetWardId: string | null,
): boolean {
  if (isSuperAdminRole(actorRole)) return true
  if (actorRole !== 'ward_admin' || !targetWardId) return false
  const ownsTarget = assignedWardIds.includes(targetWardId)
  const ownsCurrent = !currentWardId || assignedWardIds.includes(currentWardId)
  return ownsTarget && ownsCurrent
}

export function canAdminDeactivateWorkerAccount(
  actorRole: UserRole | null | undefined,
): boolean {
  return isSuperAdminRole(actorRole)
}

export function canWorkerAccessTask(
  actorWorkerId: string | null,
  taskWorkerId: string,
  accountStatus: string,
): boolean {
  return (
    accountStatus === 'active' && Boolean(actorWorkerId) && actorWorkerId === taskWorkerId
  )
}

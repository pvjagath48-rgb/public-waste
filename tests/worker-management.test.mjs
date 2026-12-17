import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { getFriendlyWorkflowError } from '../src/services/authErrors.ts'
import { matchesPortal } from '../src/utils/rbac.ts'
import {
  canAdminDeactivateWorkerAccount,
  canAdminManageWorkerAccount,
  canAdminReassignWorkerWard,
  canWorkerAccessTask,
  computeWorkerCompletionRate,
  computeWorkerPerformanceSummary,
  workerEditSchema,
} from '../src/utils/workerManagementRules.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

const WARD_A = '11111111-1111-4111-8111-111111111111'
const WARD_B = '22222222-2222-4222-8222-222222222222'
const WORKER_A = '33333333-3333-4333-8333-333333333333'
const WORKER_B = '44444444-4444-4444-8444-444444444444'

test('worker edit validation rejects invalid inputs and accepts valid details', () => {
  const valid = workerEditSchema.safeParse({
    workerId: WORKER_A,
    fullName: 'Ramesh Kumar',
    phone: '+91 98765 11111',
    address: 'Depot 4, Ward 1',
    employeeNumber: 'W-104',
    availabilityStatus: 'available',
  })
  assert.equal(valid.success, true)

  const invalid = workerEditSchema.safeParse({
    workerId: 'not-a-uuid',
    fullName: 'R',
    phone: '98765',
    address: '',
    employeeNumber: '   ',
    availabilityStatus: 'invalid_status',
  })
  assert.equal(invalid.success, false)
})

test('worker performance calculations summarize tasks and completion rates accurately', () => {
  assert.equal(computeWorkerCompletionRate(0, 0), null)
  assert.equal(computeWorkerCompletionRate(2, 6), 75)

  const summary = computeWorkerPerformanceSummary([
    {
      availability_status: 'available',
      active_tasks: 2,
      completed_tasks: 8,
      profile: { account_status: 'active' },
    },
    {
      availability_status: 'on_leave',
      active_tasks: 0,
      completed_tasks: 2,
      profile: { account_status: 'active' },
    },
    {
      availability_status: 'unavailable',
      active_tasks: 0,
      completed_tasks: 0,
      profile: { account_status: 'suspended' },
    },
  ])

  assert.equal(summary.totalWorkers, 3)
  assert.equal(summary.availableWorkers, 1)
  assert.equal(summary.onLeaveWorkers, 1)
  assert.equal(summary.suspendedWorkers, 1)
  assert.equal(summary.assignedTasksTotal, 2)
  assert.equal(summary.completedTasksTotal, 10)
  assert.equal(summary.overallCompletionRate, 83)
})

test('worker management RBAC separates Super Admin, Ward Admin, and unauthorized roles', () => {
  // Super Admin has municipality-wide manage, reassign, and deactivate rights.
  assert.equal(canAdminManageWorkerAccount('super_admin', [], WARD_B), true)
  assert.equal(canAdminManageWorkerAccount('super_admin', [], null), true)
  assert.equal(canAdminReassignWorkerWard('super_admin', [], WARD_A, WARD_B), true)
  assert.equal(canAdminDeactivateWorkerAccount('super_admin'), true)

  // Ward Admin manages only workers inside their assigned ward; cannot cross wards or deactivate.
  assert.equal(canAdminManageWorkerAccount('ward_admin', [WARD_A], WARD_A), true)
  assert.equal(canAdminManageWorkerAccount('ward_admin', [WARD_A], WARD_B), false)
  assert.equal(canAdminManageWorkerAccount('ward_admin', [WARD_A], null), false)
  assert.equal(canAdminReassignWorkerWard('ward_admin', [WARD_A], WARD_A, WARD_B), false)
  assert.equal(canAdminDeactivateWorkerAccount('ward_admin'), false)

  // Citizens and workers cannot administer worker accounts.
  assert.equal(canAdminManageWorkerAccount('worker', [WARD_A], WARD_A), false)
  assert.equal(canAdminManageWorkerAccount('citizen', [WARD_A], WARD_A), false)
})

test('worker portal login and task ownership isolate tasks to active assigned worker', () => {
  assert.equal(matchesPortal('worker', 'worker'), true)
  assert.equal(matchesPortal('worker', 'citizen'), false)
  assert.equal(matchesPortal('worker', 'ward_admin'), false)
  assert.equal(matchesPortal('worker', 'super_admin'), false)

  assert.equal(canWorkerAccessTask(WORKER_A, WORKER_A, 'active'), true)
  assert.equal(canWorkerAccessTask(WORKER_A, WORKER_B, 'active'), false)
  assert.equal(canWorkerAccessTask(WORKER_A, WORKER_A, 'suspended'), false)
  assert.equal(canWorkerAccessTask(null, WORKER_A, 'active'), false)

  assert.match(
    getFriendlyWorkflowError({
      code: '23505',
      message: 'Another worker already uses that employee number',
    }),
    /employee number/i,
  )
})

test('Phase 6 SQL migration, edge provisioning, and worker UI expose required capabilities and RLS', () => {
  const migration = read(
    'supabase/migrations/20261217120500_worker_management_enhancements.sql',
  )
  assert.match(migration, /pwm_admin_update_worker\(/)
  assert.match(migration, /pwm_super_admin_set_worker_status\(/)
  assert.match(migration, /pwm_admin_upsert_schedule\(/)
  assert.match(migration, /collection_schedules_worker_read/)
  assert.match(migration, /SECURITY DEFINER[\s\S]+SET search_path = ''/)
  assert.match(migration, /pwm_is_super_admin\(\)/)
  assert.match(migration, /pwm_can_manage_ward\(/)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.pwm_admin_update_worker/)

  const createStaffFn = read('supabase/functions/create-staff-account/index.ts')
  assert.match(createStaffFn, /from\('workers'\)/)
  assert.match(createStaffFn, /employee_number/)
  assert.match(createStaffFn, /deleteUser/)
  assert.match(createStaffFn, /ward_admin/)

  const workflowService = read('src/services/complaintWorkflowService.ts')
  assert.match(workflowService, /pwm_admin_provision_worker/)

  const workerProfile = read('src/pages/worker/WorkerProfilePage.tsx')
  assert.match(workerProfile, /Worker ID/)
  assert.match(workerProfile, /Employment status/)
  assert.match(workerProfile, /Assigned tasks/)
  assert.match(workerProfile, /Completed tasks/)
  assert.match(workerProfile, /assignedTaskCount/)
  assert.match(workerProfile, /completedTaskCount/)

  const workerTasksUi = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  assert.match(workerTasksUi, /startWorkerTask/)
  assert.match(workerTasksUi, /submitWorkerCompletion/)
  assert.match(workerTasksUi, /updateWorkerConsentLocation/)
})

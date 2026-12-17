import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  canAdminAccessWard,
  evaluateRouteAccess,
  getDashboardPath,
  getPostLoginPath,
  getRoleCapabilities,
  matchesPortal,
  PORTAL_CARDS,
} from '../src/utils/rbac.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('three dedicated login portals enforce strict portal-to-role matching', () => {
  assert.equal(PORTAL_CARDS.admin.path, '/login/admin')
  assert.equal(PORTAL_CARDS.citizen.path, '/login/citizen')
  assert.equal(PORTAL_CARDS.worker.path, '/login/worker')

  // Admin portal accepts super_admin, ward_admin, legacy admin; blocks citizen and worker
  assert.equal(matchesPortal('admin', 'super_admin'), true)
  assert.equal(matchesPortal('admin', 'ward_admin'), true)
  assert.equal(matchesPortal('admin', 'admin'), true)
  assert.equal(matchesPortal('admin', 'citizen'), false)
  assert.equal(matchesPortal('admin', 'worker'), false)

  // Citizen portal accepts only citizen
  assert.equal(matchesPortal('citizen', 'citizen'), true)
  assert.equal(matchesPortal('citizen', 'worker'), false)
  assert.equal(matchesPortal('citizen', 'ward_admin'), false)
  assert.equal(matchesPortal('citizen', 'super_admin'), false)

  // Worker portal accepts only worker
  assert.equal(matchesPortal('worker', 'worker'), true)
  assert.equal(matchesPortal('worker', 'citizen'), false)
  assert.equal(matchesPortal('worker', 'ward_admin'), false)
  assert.equal(matchesPortal('worker', 'super_admin'), false)
})

test('protected routes block unauthenticated visitors and redirect unauthorized roles', () => {
  // Unauthenticated access redirects to the matching login portal
  assert.deepEqual(
    evaluateRouteAccess({
      allowedRoles: ['super_admin', 'ward_admin', 'admin'],
      sessionPresent: false,
      profile: null,
      pathname: '/admin/dashboard',
    }),
    { allowed: false, reason: 'unauthenticated', redirectTo: '/login/admin' },
  )
  assert.deepEqual(
    evaluateRouteAccess({
      allowedRoles: ['citizen'],
      sessionPresent: false,
      profile: null,
      pathname: '/citizen/dashboard',
    }),
    { allowed: false, reason: 'unauthenticated', redirectTo: '/login/citizen' },
  )
  assert.deepEqual(
    evaluateRouteAccess({
      allowedRoles: ['worker'],
      sessionPresent: false,
      profile: null,
      pathname: '/worker/dashboard',
    }),
    { allowed: false, reason: 'unauthenticated', redirectTo: '/login/worker' },
  )

  // Suspended / disabled account is denied regardless of role
  assert.equal(
    evaluateRouteAccess({
      allowedRoles: ['citizen'],
      sessionPresent: true,
      profile: { role: 'citizen', account_status: 'suspended' },
      pathname: '/citizen/dashboard',
    }).reason,
    'inactive',
  )

  // Cross-role enforcement & redirects for every role
  for (const role of ['super_admin', 'ward_admin', 'admin', 'citizen', 'worker']) {
    const canAdmin = ['super_admin', 'ward_admin', 'admin'].includes(role)
    const adminCheck = evaluateRouteAccess({
      allowedRoles: ['super_admin', 'ward_admin', 'admin'],
      sessionPresent: true,
      profile: { role, account_status: 'active' },
      pathname: '/admin/dashboard',
    })
    assert.equal(adminCheck.allowed, canAdmin)
    if (!canAdmin) {
      assert.equal(adminCheck.reason, 'unauthorized_role')
      assert.equal(adminCheck.redirectTo, getDashboardPath(role))
    }

    const citizenCheck = evaluateRouteAccess({
      allowedRoles: ['citizen'],
      sessionPresent: true,
      profile: { role, account_status: 'active' },
      pathname: '/citizen/dashboard',
    })
    assert.equal(citizenCheck.allowed, role === 'citizen')
    if (role !== 'citizen') {
      assert.equal(citizenCheck.redirectTo, getDashboardPath(role))
    }

    const workerCheck = evaluateRouteAccess({
      allowedRoles: ['worker'],
      sessionPresent: true,
      profile: { role, account_status: 'active' },
      pathname: '/worker/profile',
    })
    assert.equal(workerCheck.allowed, role === 'worker')
    if (role !== 'worker') {
      assert.equal(workerCheck.redirectTo, getDashboardPath(role))
    }
  }
})

test('post-login redirects honor same-role deep links and drop cross-role targets', () => {
  assert.equal(
    getPostLoginPath(
      { pathname: '/citizen/dashboard', search: '?tab=report' },
      'citizen',
    ),
    '/citizen/dashboard?tab=report',
  )
  assert.equal(
    getPostLoginPath({ pathname: '/admin/dashboard' }, 'citizen'),
    '/citizen/dashboard',
  )
  assert.equal(
    getPostLoginPath({ pathname: '/worker/profile' }, 'worker'),
    '/worker/profile',
  )
  assert.equal(
    getPostLoginPath({ pathname: '/worker/dashboard' }, 'ward_admin'),
    '/admin/dashboard',
  )
})

test('Super Admin and Ward Admin capabilities and ward isolation boundaries hold', () => {
  const superCaps = getRoleCapabilities('super_admin')
  assert.equal(superCaps.canManageAllWards, true)
  assert.equal(superCaps.canManageGlobalSettings, true)
  assert.equal(superCaps.canManageWardAdminAccounts, true)
  assert.equal(superCaps.scopedWardIds, 'all')
  assert.equal(canAdminAccessWard('super_admin', [], 'ward-99'), true)

  const wardAdminCaps = getRoleCapabilities('ward_admin', ['ward-1'])
  assert.equal(wardAdminCaps.canManageAllWards, false)
  assert.equal(wardAdminCaps.canManageGlobalSettings, false)
  assert.equal(wardAdminCaps.canManageWardAdminAccounts, false)
  assert.equal(wardAdminCaps.canRegisterWorkers, true)
  assert.equal(canAdminAccessWard('ward_admin', ['ward-1'], 'ward-1'), true)
  assert.equal(canAdminAccessWard('ward_admin', ['ward-1'], 'ward-2'), false)
  assert.equal(canAdminAccessWard('ward_admin', ['ward-1'], null), false)

  const citizenCaps = getRoleCapabilities('citizen', [], 'ward-1')
  assert.equal(citizenCaps.canSubmitCitizenComplaint, true)
  assert.equal(citizenCaps.canRegisterWorkers, false)

  const workerCaps = getRoleCapabilities('worker', [], 'ward-1')
  assert.equal(workerCaps.canExecuteWorkerTasks, true)
  assert.equal(workerCaps.canManageAssignedWardComplaints, false)
})

test('session persistence and DB/server-level role escalation defenses remain wired', () => {
  const supabaseSource = read('src/lib/supabase.ts')
  assert.match(supabaseSource, /autoRefreshToken:\s*true/)
  assert.match(supabaseSource, /persistSession:\s*true/)
  assert.match(supabaseSource, /detectSessionInUrl:\s*true/)

  const authCtxSource = read('src/context/AuthContext.tsx')
  assert.match(authCtxSource, /subscribeToAuthChanges/)
  assert.match(authCtxSource, /getCurrentSession/)
  assert.match(authCtxSource, /getOwnProfile/)

  const staffFn = read('supabase/functions/create-staff-account/index.ts')
  assert.match(staffFn, /input\.targetRole === 'ward_admin' && !ctx\.isSuperAdmin/)
  assert.match(staffFn, /!ctx\.assignedWardIds\.includes\(input\.wardId\)/)

  const sqlHardening = read(
    'supabase/migrations/20261211180300_rls_storage_hardening.sql',
  )
  assert.match(
    sqlHardening,
    /GRANT UPDATE \(full_name, phone, address\) ON public\.profiles/,
  )

  const sqlGuard = read('supabase/migrations/20261217120200_rbac_self_role_guard.sql')
  assert.match(sqlGuard, /NEW\.role IS DISTINCT FROM OLD\.role/)
  assert.match(sqlGuard, /NEW\.account_status IS DISTINCT FROM OLD\.account_status/)
})

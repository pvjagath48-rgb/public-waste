import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const root = new URL('../', import.meta.url)
const migration = fs.readFileSync(
  new URL('supabase/migrations/20261217140000_phase12_ward_admin_dashboard.sql', root),
  'utf8',
)
const service = fs.readFileSync(
  new URL('src/services/wardAdminDashboardService.ts', root),
  'utf8',
)
const dashboard = fs.readFileSync(
  new URL('src/components/dashboard/admin/WardAdminDashboard.tsx', root),
  'utf8',
)

test('Phase 12 Ward Admin dashboard derives scope from assigned wards', () => {
  assert.match(
    migration,
    /CREATE OR REPLACE FUNCTION public\.pwm_get_ward_admin_dashboard\(\s*from_date date,\s*to_date date\s*\)/s,
  )
  assert.match(migration, /pwm_is_active_ward_admin\(\)/)
  assert.match(migration, /JOIN public\.ward_admins AS wa/)
  assert.match(migration, /wa\.profile_id = auth\.uid\(\)/)
  assert.match(migration, /public\.pwm_can_manage_ward\(w\.id\)/)
  assert.doesNotMatch(migration, /target_ward_id uuid/)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.pwm_get_ward_admin_dashboard/)
})

test('Phase 12 dashboard validates scoped data and exposes required local operations', () => {
  assert.match(service, /pwm_get_ward_admin_dashboard/)
  for (const field of [
    'total_citizens',
    'total_workers',
    'total_complaints',
    'pending_complaints',
    'in_progress_complaints',
    'resolved_complaints',
    'assigned_tasks',
    'collected_kg',
  ])
    assert.match(service, new RegExp(field))
  for (const feature of [
    'Verify complaints',
    'Assign / reassign workers',
    'Manage schedules',
    'ward map & worker GPS',
    'local reports',
  ])
    assert.match(dashboard, new RegExp(feature))
  assert.match(dashboard, /Scope is resolved by the database/)
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 20 notification API enforces Ward Admin recipient ward scope', () => {
  const source = read('supabase/functions/create-notification/index.ts')
  assert.match(source, /select\('id, ward_id'\)/)
  assert.match(source, /ctx\.assignedWardIds\.includes\(targetProfile\.ward_id/)
})

test('Phase 20 report APIs are bounded and the audit migration adds query indexes', () => {
  const report = read('supabase/functions/generate-report/index.ts')
  const dashboard = read('supabase/functions/get-dashboard-analytics/index.ts')
  const migration = read('supabase/migrations/20261217200000_phase20_audit_indexes.sql')
  assert.match(report, /limit\(10000\)/)
  assert.match(dashboard, /limit\(10000\)/)
  for (const index of [
    'complaints_citizen_created_idx',
    'complaints_ward_created_idx',
    'collection_tasks_worker_status_assigned_idx',
    'collection_records_task_created_idx',
    'worker_locations_ward_updated_idx',
  ])
    assert.match(migration, new RegExp(index))
})

test('Phase 20 requested audit and test reports exist and separate live verification', () => {
  assert.match(read('SECURITY_AUDIT.md'), /live Supabase project/)
  assert.match(read('TEST_REPORT.md'), /Not claimed/)
  assert.match(read('TEST_REPORT.md'), /npm test/)
})

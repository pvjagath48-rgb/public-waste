import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 15 persists mapped schedule metadata and prevents worker slot conflicts', () => {
  const migration = read(
    'supabase/migrations/20261217150000_phase15_collection_scheduling.sql',
  )
  for (const field of ['collection_area', 'task_deadline', 'latitude', 'longitude']) {
    assert.match(migration, new RegExp(field))
  }
  assert.match(migration, /pwm_prevent_worker_schedule_conflict/)
  assert.match(migration, /assigned_worker_id = NEW\.assigned_worker_id/)
  assert.match(migration, /23P01/)
  assert.match(migration, /pwm_admin_upsert_schedule\(/)
})

test('Phase 15 clients expose calendar, daily, public, worker, and navigation views', () => {
  const admin = read('src/components/dashboard/admin/AdminControlPanel.tsx')
  const citizen = read('src/components/dashboard/citizen/CitizenSchedules.tsx')
  const worker = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  for (const label of ['Calendar view', 'Daily task view', 'ROUTE PLANNING FRAMEWORK']) {
    assert.match(admin, new RegExp(label))
  }
  assert.match(citizen, /View mapped location/)
  assert.match(worker, /Navigate to collection area/)
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 14 worker dashboard exposes mobile field workflow controls', () => {
  const workerUi = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  for (const label of [
    'Worker Home',
    'My Tasks',
    "Today's Schedule",
    'GPS Map',
    'Collection Records',
    'Task History',
    'Accept & start collection',
    'Google Maps Directions',
    'Before collection photo',
    'After image (required)',
    'Collected quantity',
    'Collection remarks',
    'Disable Location Sharing',
  ]) {
    assert.match(workerUi, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})

test('Phase 14 worker schedule and task access remain worker-owned', () => {
  const service = read('src/services/complaintWorkflowService.ts')
  const rls = read(
    'supabase/migrations/20261217120500_worker_management_enhancements.sql',
  )
  assert.match(service, /listWorkerSchedules/)
  assert.match(service, /eq\('profile_id', profileId\)/)
  assert.match(service, /eq\('assigned_worker_id', workerData\.id\)/)
  assert.match(service, /eq\('worker_id', worker\.id\)/)
  assert.match(rls, /w\.profile_id = auth\.uid\(\)/)
  assert.match(rls, /collection_schedules_worker_read/)
})

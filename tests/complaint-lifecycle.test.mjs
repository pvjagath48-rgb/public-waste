import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { complaintStatuses } from '../src/services/citizenService.ts'
import { workflowStatuses } from '../src/services/complaintWorkflowService.ts'
import { buildComplaintTrackingSteps } from '../src/utils/complaintReportingRules.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('Phase 10 defines all 8 required lifecycle statuses cleanly in citizen and admin workflows', () => {
  const required = [
    'submitted',
    'under_review',
    'verified',
    'assigned',
    'in_progress',
    'resolved',
    'rejected',
    'reopened',
  ]
  for (const status of required) {
    assert.ok(complaintStatuses.includes(status), `Missing citizen status: ${status}`)
    assert.ok(workflowStatuses.includes(status), `Missing admin status: ${status}`)
  }
})

test('complete complaint tracking steps handle Under Review, Reopened, and Rejected lifecycles', () => {
  const underReview = buildComplaintTrackingSteps('under_review', [
    { new_status: 'submitted', changed_at: '2026-12-17T08:00:00Z' },
    { new_status: 'under_review', changed_at: '2026-12-17T08:15:00Z' },
  ])
  assert.equal(underReview.length, 6)
  assert.equal(underReview[0].state, 'completed')
  assert.equal(underReview[1].key, 'under_review')
  assert.equal(underReview[1].state, 'current')

  const resolved = buildComplaintTrackingSteps('resolved', [
    { new_status: 'submitted', changed_at: '2026-12-17T08:00:00Z' },
    { new_status: 'under_review', changed_at: '2026-12-17T08:15:00Z' },
    { new_status: 'verified', changed_at: '2026-12-17T08:30:00Z' },
    { new_status: 'assigned', changed_at: '2026-12-17T09:00:00Z' },
    { new_status: 'in_progress', changed_at: '2026-12-17T09:30:00Z' },
    { new_status: 'resolved', changed_at: '2026-12-17T10:00:00Z' },
  ])
  assert.ok(resolved.every((step) => step.state === 'completed'))

  const reopened = buildComplaintTrackingSteps('reopened', [
    { new_status: 'submitted', changed_at: '2026-12-17T08:00:00Z' },
    { new_status: 'verified', changed_at: '2026-12-17T08:30:00Z' },
    { new_status: 'resolved', changed_at: '2026-12-17T10:00:00Z' },
    { new_status: 'reopened', changed_at: '2026-12-17T11:00:00Z' },
  ])
  assert.equal(reopened.at(-1)?.key, 'reopened')
  assert.equal(reopened.at(-1)?.state, 'current')
})

test('Phase 10 SQL migration enforces status transitions, timestamps, deadlines, direct reassignment, reopen, and audit trail', () => {
  const migration = read(
    'supabase/migrations/20261217120700_complaint_lifecycle_enhancements.sql',
  )
  for (const symbol of [
    'under_review_at',
    'verified_at',
    'assigned_at',
    'started_at',
    'resolved_at',
    'reopened_at',
    'due_at',
    'pwm_validate_complaint_status',
    'pwm_complaints_stamp_lifecycle_times',
    'pwm_log_task_activity_audit',
    'pwm_admin_mark_under_review',
    'pwm_admin_set_complaint_deadline',
    'pwm_admin_assign_complaint',
    'pwm_admin_reassign_complaint',
    'pwm_reopen_complaint',
    'collection_task_reassigned',
    'complaint_deadline_set',
    'complaint_reopened',
  ]) {
    assert.ok(migration.includes(symbol), `Expected SQL symbol missing: ${symbol}`)
  }

  assert.match(migration, /REVOKE ALL ON FUNCTION public\.pwm_admin_mark_under_review/)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.pwm_admin_reassign_complaint/)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.pwm_reopen_complaint/)
  assert.match(migration, /pwm_can_manage_ward\(/)
})

test('Edge functions and portal UIs expose full lifecycle actions (review, assign, reassign, deadline, evidence, verify, reopen, feedback)', () => {
  const updateFn = read('supabase/functions/update-complaint-status/index.ts')
  assert.match(updateFn, /under_review/)
  assert.match(updateFn, /reopened/)
  assert.match(updateFn, /pwm_admin_mark_under_review/)
  assert.match(updateFn, /pwm_reopen_complaint/)

  const assignFn = read('supabase/functions/assign-worker/index.ts')
  assert.match(assignFn, /pwm_admin_reassign_complaint/)
  assert.match(assignFn, /target_due_at/)

  const adminUi = read('src/components/dashboard/admin/AdminComplaintManagement.tsx')
  assert.match(adminUi, /Mark Under Review/)
  assert.match(adminUi, /Direct reassign to another available worker/)
  assert.match(adminUi, /Target resolution deadline/)
  assert.match(adminUi, /Reopen complaint/)
  assert.match(adminUi, /Verify evidence and resolve/)
  assert.match(adminUi, /StatusHistory/)
  assert.match(adminUi, /AssignmentHistory/)

  const workerUi = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  assert.match(workerUi, /startWorkerTask/)
  assert.match(workerUi, /Before collection photo/)
  assert.match(workerUi, /After image/)
  assert.match(workerUi, /Collected quantity/)
  assert.match(workerUi, /Complete task and submit evidence/)

  const citizenUi = read('src/components/dashboard/citizen/CitizenComplaintDetails.tsx')
  assert.match(citizenUi, /Reopen complaint/)
  assert.match(citizenUi, /Rate this resolution/)
  assert.match(citizenUi, /Live Workflow Tracker/)
})

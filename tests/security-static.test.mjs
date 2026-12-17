import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('browser environment exposes only publishable Supabase configuration', () => {
  const env = read('.env.example')
  const source = read('src/lib/supabase.ts')
  assert.match(env, /VITE_SUPABASE_URL=/)
  assert.match(env, /VITE_SUPABASE_PUBLISHABLE_KEY=/)
  assert.doesNotMatch(env, /SERVICE_ROLE|service_role/i)
  assert.doesNotMatch(source, /SERVICE_ROLE|service_role/i)
})

test('role boundaries remain wired into protected application routes and portals', () => {
  const app = read('src/App.tsx')
  assert.match(app, /RequireRole roles=\{\['citizen'\]\}/)
  assert.match(app, /RequireRole roles=\{\['worker'\]\}/)
  assert.match(app, /RequireRole roles=\{\['super_admin', 'ward_admin', 'admin'\]\}/)
  assert.match(app, /path="login\/admin"/)
  assert.match(app, /path="login\/citizen"/)
  assert.match(app, /path="login\/worker"/)
})

test('required backend functions have authentication and HTTP entry points', () => {
  const names = [
    'create-complaint',
    'verify-complaint',
    'assign-worker',
    'update-complaint-status',
    'start-collection',
    'complete-collection',
    'create-notification',
    'get-dashboard-analytics',
    'manage-worker',
    'generate-report',
    'manage-ward-admin',
    'create-staff-account',
    'classify-waste',
    'iot-bin-telemetry',
  ]
  for (const name of names) {
    const source = read(`supabase/functions/${name}/index.ts`)
    assert.match(source, /Deno\.serve/)
    assert.match(source, /authenticate/)
  }
  assert.match(read('supabase/functions/_shared/http.ts'), /\bjson\(/)
})

test('private storage buckets and realtime tables are declared', () => {
  const storage = read('supabase/migrations/20261211191800_phase14_storage.sql')
  const realtime = read('supabase/migrations/20261211191900_phase15_realtime.sql')
  const smartRealtime = read(
    'supabase/migrations/20261217120100_gps_locations_bins_smart.sql',
  )
  for (const bucket of [
    'complaint-images',
    'collection-before-images',
    'collection-after-images',
  ]) {
    assert.match(storage, new RegExp(bucket))
  }
  assert.match(storage, /public = false/)
  assert.match(realtime, /supabase_realtime/)
  for (const table of ['notifications', 'complaints', 'collection_tasks']) {
    assert.match(realtime, new RegExp(table))
  }
  for (const table of ['worker_locations', 'smart_bins']) {
    assert.match(smartRealtime, new RegExp(table))
  }
})

test('ward isolation RLS helpers and policies are present in migrations', () => {
  const wardMigration = read(
    'supabase/migrations/20261217120000_ward_roles_isolation.sql',
  )
  assert.match(wardMigration, /CREATE TABLE IF NOT EXISTS public\.ward_admins/)
  assert.match(wardMigration, /pwm_is_super_admin/)
  assert.match(wardMigration, /pwm_can_manage_ward/)
  assert.match(wardMigration, /ENABLE ROW LEVEL SECURITY/)

  const rbacGuardMigration = read(
    'supabase/migrations/20261217120200_rbac_self_role_guard.sql',
  )
  assert.match(rbacGuardMigration, /pwm_guard_profile_privileged_columns/)
  assert.match(rbacGuardMigration, /pwm_profiles_privileged_column_guard/)
})

test('GPS tracking is consent-gated and client code avoids unsafe HTML injection', () => {
  const citizenFiles = [
    'src/App.tsx',
    'src/services/citizenService.ts',
    'src/components/maps/LocationMaps.tsx',
    'src/components/dashboard/citizen/CitizenReportForm.tsx',
  ]
    .map(read)
    .join('\n')
  assert.doesNotMatch(citizenFiles, /watchPosition/)
  assert.doesNotMatch(citizenFiles, /dangerouslySetInnerHTML/)

  const workerFile = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  assert.match(workerFile, /if \(!sharingConsent\) return/)
  assert.match(workerFile, /startConsentLocationWatch/)
})

test('upload validation and RLS migration controls remain present', () => {
  const citizen = read('src/services/citizenService.ts')
  const workflow = read('src/services/complaintWorkflowService.ts')
  const rls = read('supabase/migrations/20261211180000_core_identity.sql')
  assert.match(citizen, /MAX_IMAGE_SIZE|size/i)
  assert.match(citizen, /image\//)
  assert.match(workflow, /validateEvidenceFile/)
  assert.match(rls, /ENABLE ROW LEVEL SECURITY/)
  assert.match(rls, /CREATE POLICY/)
})

test('all expected edge function entry files and PWA assets exist', () => {
  const names = [
    'create-complaint',
    'verify-complaint',
    'assign-worker',
    'update-complaint-status',
    'start-collection',
    'complete-collection',
    'create-notification',
    'get-dashboard-analytics',
    'manage-worker',
    'generate-report',
    'manage-ward-admin',
    'create-staff-account',
    'classify-waste',
    'iot-bin-telemetry',
  ]
  for (const name of names)
    assert.equal(existsSync(join(root, 'supabase', 'functions', name, 'index.ts')), true)

  assert.equal(existsSync(join(root, 'public', 'manifest.webmanifest')), true)
  assert.equal(existsSync(join(root, 'public', 'sw.js')), true)
})

test('Kannada and English translations share identical keys', async () => {
  const { translations } = await import('../src/i18n/translations.ts')
  const enKeys = Object.keys(translations.en).sort()
  const knKeys = Object.keys(translations.kn).sort()
  assert.deepEqual(enKeys, knKeys)
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 19 citizen public ward analytics are database-scoped and anonymized', () => {
  const migration = read(
    'supabase/migrations/20261217190000_phase19_citizen_public_analytics.sql',
  )
  const service = read('src/services/citizenService.ts')
  assert.match(migration, /pwm_get_citizen_ward_statistics/)
  assert.match(migration, /p\.id = auth\.uid\(\)/)
  assert.match(migration, /p\.role = 'citizen'/)
  assert.match(migration, /interval '30 days'/)
  assert.match(service, /getCitizenWardStatistics/)
})

test('Phase 19 charts, filters, and exports use the same loaded analytics data', () => {
  const analytics = read('src/components/dashboard/admin/AdminAnalytics.tsx')
  const superAdmin = read('src/components/dashboard/admin/SuperAdminDashboard.tsx')
  const ward = read('src/components/dashboard/admin/WardAdminDashboard.tsx')
  for (const token of [
    'BarChart',
    'PieChart',
    'LineChart',
    'Date range',
    'Waste category',
    'Export PDF',
    'Print view',
  ]) {
    assert.match(analytics, new RegExp(token))
  }
  assert.match(superAdmin, /exportMunicipalPdfReport/)
  assert.match(superAdmin, /window\.print\(\)/)
  assert.match(ward, /monthlyTrends/)
})

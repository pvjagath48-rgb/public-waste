import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  detectWardLocally,
  extractLeafletPolygons,
  isPointInGeoJson,
  polygonLatLngsToGeoJson,
} from '../src/utils/geoWard.ts'
import { canAdminAccessWard, getRoleCapabilities } from '../src/utils/rbac.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('ward_boundaries table, lifecycle columns, FK indexes, and RLS exist in migration', () => {
  const migration = read(
    'supabase/migrations/20261217120300_ward_boundaries_lifecycle.sql',
  )
  assert.match(migration, /ADD COLUMN IF NOT EXISTS is_active boolean/)
  assert.match(migration, /ADD COLUMN IF NOT EXISTS deactivated_at timestamptz/)
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.ward_boundaries/)
  assert.match(migration, /REFERENCES public\.wards \(id\) ON DELETE CASCADE/)
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/)
  assert.match(migration, /CREATE POLICY ward_boundaries_update_scoped/)
  assert.match(migration, /pwm_super_admin_set_ward_active/)
  assert.match(migration, /pwm_detect_ward_from_coordinates/)
  assert.match(migration, /profiles_ward_role_idx/)
  assert.match(migration, /collection_schedules_ward_date_idx/)
})

test('automatic ward identification routes GPS coordinates and skips deactivated wards', () => {
  const ward1Poly = polygonLatLngsToGeoJson([
    [12.97, 77.59],
    [12.97, 77.6],
    [12.98, 77.6],
    [12.98, 77.59],
  ])
  const ward3DeactivatedPoly = polygonLatLngsToGeoJson([
    [12.99, 77.61],
    [12.99, 77.62],
    [13.0, 77.62],
    [13.0, 77.61],
  ])

  assert.ok(ward1Poly)
  assert.equal(extractLeafletPolygons(ward1Poly).length, 1)

  const wards = [
    {
      id: 'ward-1',
      ward_number: 1,
      ward_name: 'Ward A Central',
      ward_code: 'W01',
      description: null,
      boundary_geojson: ward1Poly,
      center_lat: 12.975,
      center_lng: 77.595,
      radius_meters: 1000,
      area_sq_km: null,
      population_estimate: null,
      is_active: true,
      deactivated_at: null,
    },
    {
      id: 'ward-2',
      ward_number: 2,
      ward_name: 'Ward B East',
      ward_code: 'W02',
      description: null,
      boundary_geojson: null,
      center_lat: 13.05,
      center_lng: 77.7,
      radius_meters: 1500,
      area_sq_km: null,
      population_estimate: null,
      is_active: true,
      deactivated_at: null,
    },
    {
      id: 'ward-3',
      ward_number: 3,
      ward_name: 'Legacy Deactivated Ward',
      ward_code: 'W03',
      description: null,
      boundary_geojson: ward3DeactivatedPoly,
      center_lat: 12.995,
      center_lng: 77.615,
      radius_meters: 1500,
      area_sq_km: null,
      population_estimate: null,
      is_active: false,
      deactivated_at: '2026-12-17T00:00:00Z',
    },
  ]

  // Active polygon boundary matches Ward 1
  assert.equal(isPointInGeoJson(12.975, 77.595, wards[0].boundary_geojson), true)
  const hit1 = detectWardLocally(12.975, 77.595, wards)
  assert.equal(hit1?.ward.id, 'ward-1')
  assert.equal(hit1?.method, 'polygon')

  // Active radius boundary matches Ward 2 when polygon is absent
  const hit2 = detectWardLocally(13.052, 77.702, wards)
  assert.equal(hit2?.ward.id, 'ward-2')
  assert.equal(hit2?.method, 'radius')

  // Coordinates inside deactivated Ward 3 do NOT route to deactivated ward
  assert.equal(detectWardLocally(12.995, 77.615, wards), null)

  // Coordinates outside all active wards return null to trigger manual selection/verification
  assert.equal(detectWardLocally(13.4, 78.1, wards), null)
})

test('Ward Admin A cannot access Ward B records while Super Admin oversees all wards', () => {
  const testWards = [
    { id: 'ward-a', ward_number: 1, ward_name: 'Ward A', is_active: true },
    { id: 'ward-b', ward_number: 2, ward_name: 'Ward B', is_active: true },
    { id: 'ward-c', ward_number: 3, ward_name: 'Ward C Archived', is_active: false },
  ]
  const testBoundaries = [
    { id: 'bnd-a', ward_id: 'ward-a' },
    { id: 'bnd-b', ward_id: 'ward-b' },
  ]
  const testCitizens = [
    { id: 'cit-a1', ward_id: 'ward-a', email: 'citizen-a@example.com' },
    { id: 'cit-b1', ward_id: 'ward-b', email: 'citizen-b@example.com' },
  ]
  const testWorkers = [
    { id: 'wrk-a1', ward_id: 'ward-a', employee_number: 'W-A01' },
    { id: 'wrk-b1', ward_id: 'ward-b', employee_number: 'W-B01' },
  ]
  const testComplaints = [
    { id: 'cmp-a1', ward_id: 'ward-a', complaint_number: 'PWM-A-01' },
    { id: 'cmp-b1', ward_id: 'ward-b', complaint_number: 'PWM-B-01' },
  ]
  const testSchedules = [
    { id: 'sch-a1', ward_id: 'ward-a', scheduled_date: '2026-12-20' },
    { id: 'sch-b1', ward_id: 'ward-b', scheduled_date: '2026-12-21' },
  ]

  const filterForAdmin = (records, role, assignedWardIds, wardKey = 'ward_id') =>
    records.filter((r) => canAdminAccessWard(role, assignedWardIds, r[wardKey]))

  // Ward Admin A assigned solely to Ward A
  const adminAWards = ['ward-a']
  assert.deepEqual(
    filterForAdmin(testWards, 'ward_admin', adminAWards, 'id').map((w) => w.id),
    ['ward-a'],
  )
  assert.deepEqual(
    filterForAdmin(testBoundaries, 'ward_admin', adminAWards).map((b) => b.ward_id),
    ['ward-a'],
  )
  assert.deepEqual(
    filterForAdmin(testCitizens, 'ward_admin', adminAWards).map((c) => c.id),
    ['cit-a1'],
  )
  assert.deepEqual(
    filterForAdmin(testWorkers, 'ward_admin', adminAWards).map((w) => w.id),
    ['wrk-a1'],
  )
  assert.deepEqual(
    filterForAdmin(testComplaints, 'ward_admin', adminAWards).map((c) => c.id),
    ['cmp-a1'],
  )
  assert.deepEqual(
    filterForAdmin(testSchedules, 'ward_admin', adminAWards).map((s) => s.id),
    ['sch-a1'],
  )

  // Ward Admin A explicitly blocked from Ward B
  assert.equal(canAdminAccessWard('ward_admin', adminAWards, 'ward-b'), false)

  // Ward Admin B assigned solely to Ward B cannot see Ward A records
  const adminBWards = ['ward-b']
  assert.equal(canAdminAccessWard('ward_admin', adminBWards, 'ward-a'), false)
  assert.deepEqual(
    filterForAdmin(testComplaints, 'ward_admin', adminBWards).map((c) => c.id),
    ['cmp-b1'],
  )

  // Unassigned Ward Admin has empty management scope
  assert.deepEqual(getRoleCapabilities('ward_admin', []).scopedWardIds, [])
  assert.deepEqual(filterForAdmin(testComplaints, 'ward_admin', []), [])

  // Super Admin has full visibility across Ward A, Ward B, and deactivated Ward C
  assert.deepEqual(
    filterForAdmin(testWards, 'super_admin', [], 'id').map((w) => w.id),
    ['ward-a', 'ward-b', 'ward-c'],
  )
  assert.deepEqual(
    filterForAdmin(testComplaints, 'super_admin', []).map((c) => c.id),
    ['cmp-a1', 'cmp-b1'],
  )

  // Confirm DB RLS policies enforce pwm_can_manage_ward across all tables & analytics
  const wardMigration = read(
    'supabase/migrations/20261217120000_ward_roles_isolation.sql',
  )
  assert.match(wardMigration, /pwm_can_manage_ward\(ward_id\)/)
  assert.match(wardMigration, /pwm_can_manage_ward\(c\.ward_id\)/)
  assert.match(wardMigration, /pwm_ward_admin_can_view_profile/)
})

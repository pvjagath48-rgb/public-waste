import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { parseImportedWardGeoJson } from '../src/utils/geoWard.ts'
import {
  COMPLAINT_MARKER_COLORS,
  COMPLAINT_MARKER_LEGEND,
  filterWardsByQuery,
  getComplaintStatusLabel,
  getMapMarkerColor,
  rankNearbyCollectionPoints,
} from '../src/utils/mapSystemRules.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('Phase 8 marker colors and status labels match exact municipal specification', () => {
  assert.equal(COMPLAINT_MARKER_COLORS.submitted, '#2563eb') // Blue
  assert.equal(COMPLAINT_MARKER_COLORS.verified, '#f97316') // Orange (Under Review)
  assert.equal(COMPLAINT_MARKER_COLORS.assigned, '#7c3aed') // Purple
  assert.equal(COMPLAINT_MARKER_COLORS.in_progress, '#eab308') // Yellow
  assert.equal(COMPLAINT_MARKER_COLORS.resolved, '#16a34a') // Green
  assert.equal(COMPLAINT_MARKER_COLORS.rejected, '#dc2626') // Red

  assert.equal(getComplaintStatusLabel('verified'), 'Under Review')
  assert.equal(getMapMarkerColor({ status: 'submitted' }), '#2563eb')
  assert.equal(getMapMarkerColor({ status: 'verified' }), '#f97316')
  assert.equal(getMapMarkerColor({ status: 'assigned' }), '#7c3aed')
  assert.equal(getMapMarkerColor({ status: 'in_progress' }), '#eab308')
  assert.equal(getMapMarkerColor({ status: 'resolved' }), '#16a34a')
  assert.equal(getMapMarkerColor({ status: 'rejected' }), '#dc2626')

  assert.equal(COMPLAINT_MARKER_LEGEND.length, 6)
  assert.equal(getMapMarkerColor({ tone: 'citizen' }), '#0d9488')
  assert.equal(getMapMarkerColor({ tone: 'worker' }), '#15803d')
  assert.equal(getMapMarkerColor({ tone: 'bin' }), '#0284c7')
})

test('ward search and nearby collection point distance ranking behave accurately', () => {
  const wards = [
    { id: 'w1', ward_number: 1, ward_name: 'Central Market', ward_code: 'CM-01' },
    { id: 'w2', ward_number: 2, ward_name: 'Green Park', ward_code: 'GP-02' },
    { id: 'w3', ward_number: 12, ward_name: 'Riverfront', ward_code: 'RF-12' },
  ]

  assert.deepEqual(
    filterWardsByQuery(wards, 'green').map((w) => w.id),
    ['w2'],
  )
  assert.deepEqual(
    filterWardsByQuery(wards, 'RF-12').map((w) => w.id),
    ['w3'],
  )
  assert.deepEqual(
    filterWardsByQuery(wards, 'ward 1').map((w) => w.id),
    ['w1', 'w3'],
  )
  assert.deepEqual(
    filterWardsByQuery(wards, '', 'w2').map((w) => w.id),
    ['w2'],
  )

  const bins = [
    { id: 'far', ward_id: 'w1', latitude: 12.99, longitude: 77.61 },
    { id: 'none', ward_id: 'w1', latitude: null, longitude: null },
    { id: 'near', ward_id: 'w1', latitude: 12.9718, longitude: 77.5948 },
  ]

  const rankedWithGps = rankNearbyCollectionPoints(bins, {
    latitude: 12.9716,
    longitude: 77.5946,
  })
  assert.equal(rankedWithGps.length, 2)
  assert.equal(rankedWithGps[0].id, 'near')
  assert.ok((rankedWithGps[0].distanceMeters ?? 9999) < 100)
  assert.equal(rankedWithGps[1].id, 'far')

  const withoutGps = rankNearbyCollectionPoints(bins, null)
  assert.equal(withoutGps[0].distanceMeters, null)
})

test('parseImportedWardGeoJson imports FeatureCollection, Feature, and Polygon and rejects invalid inputs', () => {
  const featureCollection = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [77.59, 12.97],
              [77.6, 12.97],
              [77.6, 12.98],
              [77.59, 12.97],
            ],
          ],
        },
      },
    ],
  })

  const imported = parseImportedWardGeoJson(featureCollection)
  assert.equal(imported.boundaryGeoJson.type, 'Polygon')
  assert.equal(imported.vertices.length, 4)
  assert.ok(imported.centroid !== null)

  assert.throws(() => parseImportedWardGeoJson('{bad json'), /Invalid JSON/)
  assert.throws(
    () =>
      parseImportedWardGeoJson(
        JSON.stringify({ type: 'FeatureCollection', features: [] }),
      ),
    /does not contain/,
  )
  assert.throws(
    () =>
      parseImportedWardGeoJson(
        JSON.stringify({ type: 'Point', coordinates: [77.59, 12.97] }),
      ),
    /Polygon, MultiPolygon, or Feature/,
  )
})

test('all role portals wire interactive maps, accuracy circles, zoom controls, and boundary editing', () => {
  const sharedLayers = read('src/components/maps/MapSharedLayers.tsx')
  assert.match(sharedLayers, /MapZoomOverlay/)
  assert.match(sharedLayers, /Zoom in map/)
  assert.match(sharedLayers, /Zoom out map/)
  assert.match(sharedLayers, /onSelectWard/)

  const locationMaps = read('src/components/maps/LocationMaps.tsx')
  assert.match(locationMaps, /getMapMarkerColor/)
  assert.match(locationMaps, /showAccuracyCircles/)
  assert.match(locationMaps, /COMPLAINT_MARKER_LEGEND/)
  assert.match(locationMaps, /<Circle/)

  const workspace = read('src/components/maps/WardInteractiveMapWorkspace.tsx')
  assert.match(workspace, /Search by ward/)
  assert.match(workspace, /Search by complaint/)
  assert.match(workspace, /Complaint status/)
  assert.match(workspace, /Worker locations filter/)
  assert.match(workspace, /GPS accuracy circles/)
  assert.match(workspace, /Nearby collection points/)
  assert.match(workspace, /Fit Map View/)
  assert.match(workspace, /Refresh Map/)

  const citizenMap = read('src/components/dashboard/citizen/CitizenWardMap.tsx')
  assert.match(citizenMap, /roleMode="citizen"/)
  assert.match(citizenMap, /listPublicSmartBins/)

  const citizenPage = read('src/pages/citizen/CitizenPage.tsx')
  assert.match(citizenPage, /CitizenWardMap/)
  assert.match(citizenPage, /ward_map/)

  const workerTasks = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  assert.match(workerTasks, /Assigned Ward Map/)
  assert.match(workerTasks, /roleMode="worker"/)

  const adminSmart = read('src/components/dashboard/admin/AdminSmartFeatures.tsx')
  assert.match(adminSmart, /roleMode=\{isSuperAdmin \? 'admin' : 'ward_admin'\}/)

  const wardModule = read('src/components/dashboard/admin/WardManagementModule.tsx')
  assert.match(wardModule, /parseImportedWardGeoJson/)
  assert.match(wardModule, /Import \.geojson/)
  assert.match(wardModule, /Apply GeoJSON to Map/)
  assert.match(wardModule, /Export GeoJSON/)
})

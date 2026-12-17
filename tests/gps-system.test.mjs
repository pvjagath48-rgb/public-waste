import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  assessGpsAccuracy,
  formatDistance,
  haversineDistanceMeters,
  isSecureOriginHostname,
  isValidCoordinates,
  mapGeolocationErrorMessage,
  shouldPublishWorkerLocationUpdate,
} from '../src/utils/gpsRules.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('GPS coordinate validation, origin security, and accuracy assessment behave safely', () => {
  assert.equal(isValidCoordinates(12.9716, 77.5946), true)
  assert.equal(isValidCoordinates(-90, 180), true)
  assert.equal(isValidCoordinates(91, 0), false)
  assert.equal(isValidCoordinates(10, 181), false)
  assert.equal(isValidCoordinates(Number.NaN, 77), false)
  assert.equal(isValidCoordinates(null, null), false)

  assert.equal(isSecureOriginHostname(true, 'municipality.gov'), true)
  assert.equal(isSecureOriginHostname(false, 'localhost'), true)
  assert.equal(isSecureOriginHostname(false, '127.0.0.1'), true)
  assert.equal(isSecureOriginHostname(false, '192.168.1.40'), false)
  assert.equal(isSecureOriginHostname(false, 'example.com'), false)

  assert.equal(assessGpsAccuracy(12).tone, 'success')
  assert.equal(assessGpsAccuracy(60).tone, 'info')
  assert.equal(assessGpsAccuracy(220).tone, 'warning')
  assert.equal(assessGpsAccuracy(null).tone, 'neutral')

  const dist = haversineDistanceMeters(12.9716, 77.5946, 12.9806, 77.5946)
  assert.ok(dist > 950 && dist < 1050)
  assert.equal(formatDistance(420), '420 m')
  assert.equal(formatDistance(1550), '1.55 km')
})

test('worker GPS update filter prevents unnecessary updates and preserves movement/heartbeats', () => {
  const t0 = 1_700_000_000_000
  const base = {
    latitude: 12.9716,
    longitude: 77.5946,
    accuracyMeters: 20,
    timestampMs: t0,
  }

  // Initial fix always publishes
  const initial = shouldPublishWorkerLocationUpdate(null, base)
  assert.equal(initial.shouldPublish, true)
  assert.equal(initial.reason, 'initial_fix')

  // Invalid coordinates never publish
  const invalid = shouldPublishWorkerLocationUpdate(base, {
    ...base,
    latitude: 200,
    timestampMs: t0 + 10_000,
  })
  assert.equal(invalid.shouldPublish, false)
  assert.equal(invalid.reason, 'invalid_coordinates')

  // Stationary position inside burst/heartbeat window is suppressed
  const sameSpotSoon = shouldPublishWorkerLocationUpdate(base, {
    latitude: 12.971605,
    longitude: 77.594605,
    accuracyMeters: 18,
    timestampMs: t0 + 6_000,
  })
  assert.equal(sameSpotSoon.shouldPublish, false)
  assert.equal(sameSpotSoon.reason, 'throttled')

  // Movement too quickly (< 5s burst guard) waits until interval passes
  const burstMove = shouldPublishWorkerLocationUpdate(base, {
    latitude: 12.9721,
    longitude: 77.5946,
    accuracyMeters: 18,
    timestampMs: t0 + 2_000,
  })
  assert.equal(burstMove.shouldPublish, false)

  // Meaningful movement (> 5m) after burst interval publishes
  const realMove = shouldPublishWorkerLocationUpdate(base, {
    latitude: 12.9722,
    longitude: 77.5946,
    accuracyMeters: 15,
    timestampMs: t0 + 6_000,
  })
  assert.equal(realMove.shouldPublish, true)
  assert.equal(realMove.reason, 'displacement')

  // Stationary heartbeat publishes after 30 seconds
  const heartbeat = shouldPublishWorkerLocationUpdate(base, {
    ...base,
    timestampMs: t0 + 31_000,
  })
  assert.equal(heartbeat.shouldPublish, true)
  assert.equal(heartbeat.reason, 'heartbeat')

  // Sharp accuracy improvement (>= 25m) after 2s publishes
  const coarse = { ...base, accuracyMeters: 120 }
  const sharpened = shouldPublishWorkerLocationUpdate(coarse, {
    ...coarse,
    accuracyMeters: 12,
    timestampMs: t0 + 2_500,
  })
  assert.equal(sharpened.shouldPublish, true)
  assert.equal(sharpened.reason, 'accuracy_improved')
})

test('geolocation error mapping covers denied, unavailable, timeout, and non-HTTPS cases', () => {
  assert.match(mapGeolocationErrorMessage({ code: 1, secureOrigin: false }), /HTTPS/i)
  assert.match(mapGeolocationErrorMessage({ code: 1, secureOrigin: true }), /denied/i)
  assert.match(
    mapGeolocationErrorMessage({ code: 2, secureOrigin: true }),
    /unavailable/i,
  )
  assert.match(mapGeolocationErrorMessage({ code: 3, secureOrigin: true }), /timed out/i)
})

test('Citizen, Worker, Admin GPS UI and logout cleanup follow real-GPS & zero-fake-coordinate rules', () => {
  const gpsService = read('src/services/gpsService.ts')
  assert.match(gpsService, /navigator\.geolocation\.getCurrentPosition/)
  assert.match(gpsService, /navigator\.geolocation\.watchPosition/)
  assert.match(gpsService, /navigator\.geolocation\.clearWatch/)
  assert.match(gpsService, /enableHighAccuracy:\s*true/)
  assert.match(gpsService, /stopActiveWorkerLocationTracking/)

  const citizenForm = read('src/components/dashboard/citizen/CitizenReportForm.tsx')
  assert.match(citizenForm, /Use My Current Location/)
  assert.match(citizenForm, /Refresh Location/)
  assert.match(citizenForm, /Reverse Geocode Address/)
  assert.match(citizenForm, /LocationPickerMap/)
  assert.match(citizenForm, /locationAccuracyM/)

  const citizenDetail = read(
    'src/components/dashboard/citizen/CitizenComplaintDetails.tsx',
  )
  assert.match(citizenDetail, /location_accuracy_m/)
  assert.match(citizenDetail, /ComplaintLocationMap/)

  const workerTasks = read('src/components/dashboard/worker/WorkerTaskManagement.tsx')
  assert.match(workerTasks, /Enable Location Sharing/)
  assert.match(workerTasks, /Disable Location Sharing/)
  assert.match(workerTasks, /startConsentLocationWatch/)
  assert.match(workerTasks, /shouldPublishWorkerLocationUpdate/)
  assert.match(workerTasks, /registerWorkerTrackingStopper/)
  assert.match(workerTasks, /unregisterLogoutStopper\(\)/)

  const authSvc = read('src/services/authService.ts')
  assert.match(authSvc, /stopActiveWorkerLocationTracking/)

  const authCtx = read('src/context/AuthContext.tsx')
  assert.match(authCtx, /stopActiveWorkerLocationTracking/)

  const adminMap = read('src/components/dashboard/admin/AdminSmartFeatures.tsx')
  assert.match(adminMap, /Authorized Live Worker Locations/)
  assert.match(adminMap, /Mapped Complaint Locations & GPS Accuracy/)
  assert.match(adminMap, /Filter by ward/)
  assert.match(adminMap, /accuracy_meters/)
  assert.match(adminMap, /last_updated_at/)

  const maps = read('src/components/maps/LocationMaps.tsx')
  assert.doesNotMatch(maps, /20\.5937/)
  assert.doesNotMatch(maps, /78\.9629/)
  assert.doesNotMatch(maps, /12\.9716/)
  assert.doesNotMatch(maps, /77\.5946/)
})

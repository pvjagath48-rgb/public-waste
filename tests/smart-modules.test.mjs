import assert from 'node:assert/strict'
import test from 'node:test'
import { isPointInGeoJson, detectWardLocally } from '../src/utils/geoWard.ts'
import { optimizeCollectionRoute } from '../src/utils/routeOptimization.ts'
import { classifyWasteLocally } from '../src/services/aiClassificationService.ts'

test('isPointInGeoJson and detectWardLocally match polygon and radius boundaries accurately', () => {
  const wards = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      ward_number: 1,
      ward_name: 'Central Ward',
      ward_code: 'W01',
      description: null,
      boundary_geojson: {
        type: 'Polygon',
        coordinates: [
          [
            [77.59, 12.97],
            [77.6, 12.97],
            [77.6, 12.98],
            [77.59, 12.98],
            [77.59, 12.97],
          ],
        ],
      },
      center_lat: 12.975,
      center_lng: 77.595,
      radius_meters: 1000,
      area_sq_km: null,
      population_estimate: null,
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      ward_number: 2,
      ward_name: 'East Ward',
      ward_code: 'W02',
      description: null,
      boundary_geojson: null,
      center_lat: 12.99,
      center_lng: 77.63,
      radius_meters: 1500,
      area_sq_km: null,
      population_estimate: null,
    },
  ]

  assert.equal(isPointInGeoJson(12.975, 77.595, wards[0].boundary_geojson), true)
  assert.equal(isPointInGeoJson(12.985, 77.595, wards[0].boundary_geojson), false)

  const polyMatch = detectWardLocally(12.975, 77.595, wards)
  assert.equal(polyMatch?.ward.ward_number, 1)
  assert.equal(polyMatch?.method, 'polygon')

  const radiusMatch = detectWardLocally(12.992, 77.632, wards)
  assert.equal(radiusMatch?.ward.ward_number, 2)
  assert.equal(radiusMatch?.method, 'radius')

  assert.equal(detectWardLocally(13.5, 78.2, wards), null)
})

test('optimizeCollectionRoute produces valid ordered stops and positive distance', () => {
  const result = optimizeCollectionRoute(
    [
      {
        id: 'a',
        label: 'Far stop',
        kind: 'complaint',
        latitude: 12.99,
        longitude: 77.62,
        priority: 'normal',
      },
      {
        id: 'b',
        label: 'Near stop',
        kind: 'complaint',
        latitude: 12.972,
        longitude: 77.595,
        priority: 'normal',
      },
      {
        id: 'c',
        label: 'Mid bin',
        kind: 'smart_bin',
        latitude: 12.98,
        longitude: 77.61,
        priority: 'high',
      },
    ],
    { latitude: 12.9716, longitude: 77.5946 },
  )

  assert.equal(result.stops.length, 3)
  assert.equal(result.stops[0]?.id, 'b')
  assert.ok(result.totalDistanceMeters > 1000)
  assert.ok(result.polyline.length === 4)
  assert.match(
    result.googleMapsMultiStopUrl ?? '',
    /^https:\/\/www\.google\.com\/maps\/dir\//,
  )
})

test('classifyWasteLocally identifies hazardous and organic waste accurately', () => {
  const categories = ['Organic Waste', 'Plastic & Recyclables', 'Hazardous & Medical']
  const med = classifyWasteLocally(
    'Medical syringes dumped',
    'Needles near clinic gate',
    categories,
  )
  assert.equal(med.suggestedCategory, 'Hazardous & Medical')
  assert.equal(med.suggestedPriority, 'urgent')
  assert.equal(med.method, 'heuristic_text')

  const org = classifyWasteLocally('Rotting food pile', 'Wet vegetable waste', categories)
  assert.equal(org.suggestedCategory, 'Organic Waste')
})

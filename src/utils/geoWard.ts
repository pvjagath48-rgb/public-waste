import type { WardBoundaryGeoJson, WardRecord } from '../types/waste.ts'
import { haversineDistanceMeters } from '../services/gpsService.ts'

type CoordinatePair = [number, number]

function isCoordinatePair(value: unknown): value is CoordinatePair {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  )
}

function unwrapGeoJsonGeometry(geojson: WardBoundaryGeoJson | null): {
  type: 'Polygon' | 'MultiPolygon'
  coordinates: unknown
} | null {
  if (!geojson) return null
  if (geojson.type === 'Feature') {
    return geojson.geometry ?? null
  }
  return {
    type: geojson.type,
    coordinates: geojson.coordinates,
  }
}

function pointInRing(lat: number, lng: number, ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const pi = ring[i]
    const pj = ring[j]
    if (!isCoordinatePair(pi) || !isCoordinatePair(pj)) continue
    const [xi, yi] = pi
    const [xj, yj] = pj
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function pointInPolygonRings(lat: number, lng: number, rings: unknown): boolean {
  if (!Array.isArray(rings) || rings.length === 0) return false
  if (!pointInRing(lat, lng, rings[0])) return false
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(lat, lng, rings[i])) return false
  }
  return true
}

export function isPointInGeoJson(
  lat: number,
  lng: number,
  geojson: WardBoundaryGeoJson | null,
): boolean {
  const geom = unwrapGeoJsonGeometry(geojson)
  if (!geom) return false

  if (geom.type === 'Polygon') {
    return pointInPolygonRings(lat, lng, geom.coordinates)
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    return geom.coordinates.some((poly) => pointInPolygonRings(lat, lng, poly))
  }
  return false
}

export function detectWardLocally(
  lat: number,
  lng: number,
  wards: WardRecord[],
): { ward: WardRecord; method: 'polygon' | 'radius' } | null {
  const activeWards = wards.filter((ward) => ward.is_active !== false)
  const polygonMatch = activeWards.find((ward) =>
    isPointInGeoJson(lat, lng, ward.boundary_geojson),
  )
  if (polygonMatch) {
    return { ward: polygonMatch, method: 'polygon' }
  }

  let closest: { ward: WardRecord; distance: number } | null = null
  for (const ward of activeWards) {
    if (ward.center_lat === null || ward.center_lng === null) continue
    const distance = haversineDistanceMeters(lat, lng, ward.center_lat, ward.center_lng)
    const radius = ward.radius_meters ?? 2000
    if (distance <= radius && (!closest || distance < closest.distance)) {
      closest = { ward, distance }
    }
  }
  return closest ? { ward: closest.ward, method: 'radius' } : null
}

/**
 * Extracts Leaflet [lat, lng] ring arrays from a GeoJSON Polygon/MultiPolygon/Feature.
 */
export function extractLeafletPolygons(
  geojson: WardBoundaryGeoJson | null,
): Array<Array<[number, number]>> {
  const geom = unwrapGeoJsonGeometry(geojson)
  if (!geom || !Array.isArray(geom.coordinates)) return []

  const convertRing = (ring: unknown): Array<[number, number]> => {
    if (!Array.isArray(ring)) return []
    return ring
      .filter(isCoordinatePair)
      .map(([lng, lat]) => [lat, lng] as [number, number])
  }

  if (geom.type === 'Polygon') {
    const outer = convertRing(geom.coordinates[0])
    return outer.length >= 3 ? [outer] : []
  }
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates
      .map((poly) => (Array.isArray(poly) ? convertRing(poly[0]) : []))
      .filter((ring) => ring.length >= 3)
  }
  return []
}

export function polygonLatLngsToGeoJson(
  vertices: Array<[number, number]>,
): WardBoundaryGeoJson | null {
  if (vertices.length < 3) return null
  const ring = vertices.map(([lat, lng]) => [
    Number(lng.toFixed(6)),
    Number(lat.toFixed(6)),
  ])
  const first = ring[0]!
  const last = ring[ring.length - 1]!
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0]!, first[1]!])
  }
  return {
    type: 'Polygon',
    coordinates: [ring],
  }
}

export function computePolygonCentroid(
  vertices: Array<[number, number]>,
): { lat: number; lng: number } | null {
  if (!vertices.length) return null
  const sum = vertices.reduce(
    (acc, [lat, lng]) => ({ lat: acc.lat + lat, lng: acc.lng + lng }),
    { lat: 0, lng: 0 },
  )
  return {
    lat: Number((sum.lat / vertices.length).toFixed(6)),
    lng: Number((sum.lng / vertices.length).toFixed(6)),
  }
}

export function parseImportedWardGeoJson(rawJsonText: string): {
  boundaryGeoJson: WardBoundaryGeoJson
  vertices: Array<[number, number]>
  centroid: { lat: number; lng: number } | null
} {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJsonText)
  } catch {
    throw new Error('Invalid JSON syntax in GeoJSON file or text.')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('GeoJSON must be a valid JSON object.')
  }

  const candidate = parsed as Record<string, unknown>
  let geometryObject: unknown = parsed

  if (candidate.type === 'FeatureCollection') {
    const features = candidate.features
    if (!Array.isArray(features) || features.length === 0) {
      throw new Error('GeoJSON FeatureCollection does not contain any features.')
    }
    const polyFeature = features.find((f) => {
      if (!f || typeof f !== 'object') return false
      const geom = (f as { geometry?: { type?: string } }).geometry
      return geom?.type === 'Polygon' || geom?.type === 'MultiPolygon'
    })
    if (!polyFeature) {
      throw new Error(
        'GeoJSON FeatureCollection must contain a Polygon or MultiPolygon feature.',
      )
    }
    geometryObject = (polyFeature as { geometry: unknown }).geometry
  } else if (candidate.type === 'Feature') {
    geometryObject = candidate.geometry
  }

  if (!geometryObject || typeof geometryObject !== 'object') {
    throw new Error('GeoJSON does not include a valid geometry object.')
  }

  const geomType = (geometryObject as { type?: unknown }).type
  if (geomType !== 'Polygon' && geomType !== 'MultiPolygon') {
    throw new Error('Ward boundary GeoJSON must be a Polygon, MultiPolygon, or Feature.')
  }

  const boundaryGeoJson = geometryObject as WardBoundaryGeoJson
  const polygons = extractLeafletPolygons(boundaryGeoJson)
  const vertices = polygons[0] ?? []
  if (vertices.length < 3) {
    throw new Error(
      'Polygon boundary must contain at least 3 valid [longitude, latitude] coordinates.',
    )
  }

  return {
    boundaryGeoJson,
    vertices,
    centroid: computePolygonCentroid(vertices),
  }
}

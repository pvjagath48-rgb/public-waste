export interface RoutingCoordinate {
  latitude: number
  longitude: number
}

export interface DrivingRoute {
  distanceMeters: number
  durationSeconds: number
  geometry: Array<[number, number]>
  provider: string
}

/**
 * Optional routing-engine adapter. Configure VITE_ROUTING_ENGINE_URL with an
 * OSRM-compatible service; otherwise callers must use the geometric estimate.
 */
export async function calculateDrivingRoute(
  coordinates: RoutingCoordinate[],
): Promise<DrivingRoute | null> {
  const baseUrl = import.meta.env.VITE_ROUTING_ENGINE_URL?.trim()
  if (!baseUrl || coordinates.length < 2) return null
  const path = coordinates
    .map((point) => `${point.longitude},${point.latitude}`)
    .join(';')
  const response = await fetch(
    `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${path}?overview=full&geometries=geojson`,
  )
  if (!response.ok) throw new Error(`Routing engine returned HTTP ${response.status}.`)
  const body = (await response.json()) as {
    routes?: Array<{
      distance?: number
      duration?: number
      geometry?: { coordinates?: Array<[number, number]> }
    }>
  }
  const route = body.routes?.[0]
  if (
    !route?.geometry?.coordinates ||
    route.distance === undefined ||
    route.duration === undefined
  ) {
    throw new Error('Routing engine returned no usable route.')
  }
  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    provider: baseUrl,
  }
}

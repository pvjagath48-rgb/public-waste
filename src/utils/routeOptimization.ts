import { haversineDistanceMeters } from '../services/gpsService.ts'

export interface RouteStop {
  id: string
  label: string
  kind: 'complaint' | 'smart_bin'
  latitude: number
  longitude: number
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  detail?: string
}

export interface OptimizedStop extends RouteStop {
  order: number
  legDistanceMeters: number
}

export interface OptimizedRouteResult {
  stops: OptimizedStop[]
  totalDistanceMeters: number
  estimatedMinutes: number
  polyline: Array<[number, number]>
  googleMapsMultiStopUrl: string | null
}

function routeLength(
  ordered: RouteStop[],
  start?: { latitude: number; longitude: number } | null,
): number {
  if (!ordered.length) return 0
  let total = 0
  if (start) {
    total += haversineDistanceMeters(
      start.latitude,
      start.longitude,
      ordered[0]!.latitude,
      ordered[0]!.longitude,
    )
  }
  for (let i = 1; i < ordered.length; i += 1) {
    total += haversineDistanceMeters(
      ordered[i - 1]!.latitude,
      ordered[i - 1]!.longitude,
      ordered[i]!.latitude,
      ordered[i]!.longitude,
    )
  }
  return total
}

export function optimizeCollectionRoute(
  stops: RouteStop[],
  start?: { latitude: number; longitude: number } | null,
): OptimizedRouteResult {
  if (stops.length === 0) {
    return {
      stops: [],
      totalDistanceMeters: 0,
      estimatedMinutes: 0,
      polyline: [],
      googleMapsMultiStopUrl: null,
    }
  }

  // Nearest-neighbor initial tour, preferring urgent stops when distances are close
  const remaining = [...stops]
  const ordered: RouteStop[] = []
  let currentLat = start?.latitude ?? remaining[0]!.latitude
  let currentLng = start?.longitude ?? remaining[0]!.longitude

  if (!start) {
    const urgentIdx = remaining.findIndex((s) => s.priority === 'urgent')
    const seedIdx = urgentIdx >= 0 ? urgentIdx : 0
    const [first] = remaining.splice(seedIdx, 1)
    if (first) {
      ordered.push(first)
      currentLat = first.latitude
      currentLng = first.longitude
    }
  }

  while (remaining.length > 0) {
    let bestIdx = 0
    let bestScore = Infinity
    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i]!
      const dist = haversineDistanceMeters(
        currentLat,
        currentLng,
        candidate.latitude,
        candidate.longitude,
      )
      const priorityMultiplier =
        candidate.priority === 'urgent' ? 0.7 : candidate.priority === 'high' ? 0.85 : 1
      const score = dist * priorityMultiplier
      if (score < bestScore) {
        bestScore = score
        bestIdx = i
      }
    }
    const [chosen] = remaining.splice(bestIdx, 1)
    if (chosen) {
      ordered.push(chosen)
      currentLat = chosen.latitude
      currentLng = chosen.longitude
    }
  }

  // 2-opt refinement on pure distance for clean geometric path
  if (ordered.length >= 4) {
    let improved = true
    let iterations = 0
    while (improved && iterations < 50) {
      improved = false
      iterations += 1
      for (let i = 0; i < ordered.length - 2; i += 1) {
        for (let k = i + 1; k < ordered.length - 1; k += 1) {
          const candidate = [
            ...ordered.slice(0, i + 1),
            ...ordered.slice(i + 1, k + 1).reverse(),
            ...ordered.slice(k + 1),
          ]
          if (routeLength(candidate, start) + 1 < routeLength(ordered, start)) {
            ordered.splice(0, ordered.length, ...candidate)
            improved = true
          }
        }
      }
    }
  }

  const resultStops: OptimizedStop[] = []
  let totalDistance = 0
  let prevLat = start?.latitude ?? ordered[0]!.latitude
  let prevLng = start?.longitude ?? ordered[0]!.longitude

  ordered.forEach((stop, index) => {
    const leg =
      index === 0 && !start
        ? 0
        : haversineDistanceMeters(prevLat, prevLng, stop.latitude, stop.longitude)
    totalDistance += leg
    resultStops.push({
      ...stop,
      order: index + 1,
      legDistanceMeters: Math.round(leg),
    })
    prevLat = stop.latitude
    prevLng = stop.longitude
  })

  const polyline: Array<[number, number]> = []
  if (start) polyline.push([start.latitude, start.longitude])
  resultStops.forEach((s) => polyline.push([s.latitude, s.longitude]))

  // Urban collection vehicle estimate: 20 km/h + 4 minutes per stop
  const travelMinutes = (totalDistance / 1000 / 20) * 60 + resultStops.length * 4

  let googleMapsMultiStopUrl: string | null = null
  if (resultStops.length > 0) {
    const origin = start
      ? `${start.latitude},${start.longitude}`
      : `${resultStops[0]!.latitude},${resultStops[0]!.longitude}`
    const last = resultStops[resultStops.length - 1]!
    const waypoints = (start ? resultStops.slice(0, -1) : resultStops.slice(1, -1))
      .slice(0, 8)
      .map((s) => `${s.latitude},${s.longitude}`)
      .join('|')
    const url = new URL('https://www.google.com/maps/dir/')
    url.searchParams.set('api', '1')
    url.searchParams.set('origin', origin)
    url.searchParams.set('destination', `${last.latitude},${last.longitude}`)
    if (waypoints) url.searchParams.set('waypoints', waypoints)
    url.searchParams.set('travelmode', 'driving')
    googleMapsMultiStopUrl = url.toString()
  }

  return {
    stops: resultStops,
    totalDistanceMeters: Math.round(totalDistance),
    estimatedMinutes: Math.round(travelMinutes),
    polyline,
    googleMapsMultiStopUrl,
  }
}

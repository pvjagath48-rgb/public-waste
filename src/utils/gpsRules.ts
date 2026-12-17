export type GpsPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported'

export interface GpsCoordinateSample {
  latitude: number
  longitude: number
  accuracyMeters: number | null
  timestampMs: number
}

export interface WorkerPublishDecision {
  shouldPublish: boolean
  reason:
    | 'initial_fix'
    | 'invalid_coordinates'
    | 'displacement'
    | 'accuracy_improved'
    | 'heartbeat'
    | 'throttled'
  distanceMeters: number
}

export function isValidCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): boolean {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  )
}

export function isSecureOriginHostname(
  isSecureContext: boolean,
  hostname: string,
): boolean {
  if (isSecureContext) return true
  const normalized = hostname.trim().toLowerCase()
  return (
    normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]'
  )
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(2)} km`
}

export function assessGpsAccuracy(accuracyMeters: number | null | undefined): {
  label: string
  tone: 'success' | 'info' | 'warning' | 'neutral'
} {
  if (accuracyMeters == null || !Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return { label: 'Manual / unknown accuracy', tone: 'neutral' }
  }
  if (accuracyMeters <= 25) {
    return { label: 'High accuracy GPS', tone: 'success' }
  }
  if (accuracyMeters <= 100) {
    return { label: 'Moderate GPS accuracy', tone: 'info' }
  }
  return { label: 'Low GPS accuracy (coarse fix)', tone: 'warning' }
}

export function shouldPublishWorkerLocationUpdate(
  previous: GpsCoordinateSample | null,
  next: GpsCoordinateSample,
  options: {
    minBurstIntervalMs?: number
    minDisplacementMeters?: number
    maxHeartbeatIntervalMs?: number
    minAccuracyImprovementMeters?: number
  } = {},
): WorkerPublishDecision {
  if (!isValidCoordinates(next.latitude, next.longitude)) {
    return {
      shouldPublish: false,
      reason: 'invalid_coordinates',
      distanceMeters: 0,
    }
  }

  if (!previous) {
    return {
      shouldPublish: true,
      reason: 'initial_fix',
      distanceMeters: 0,
    }
  }

  const minBurstIntervalMs = options.minBurstIntervalMs ?? 5000
  const minDisplacementMeters = options.minDisplacementMeters ?? 5
  const maxHeartbeatIntervalMs = options.maxHeartbeatIntervalMs ?? 30000
  const minAccuracyImprovementMeters = options.minAccuracyImprovementMeters ?? 25

  const elapsedMs = Math.max(0, next.timestampMs - previous.timestampMs)
  const distanceMeters = haversineDistanceMeters(
    previous.latitude,
    previous.longitude,
    next.latitude,
    next.longitude,
  )

  if (
    previous.accuracyMeters !== null &&
    next.accuracyMeters !== null &&
    previous.accuracyMeters - next.accuracyMeters >= minAccuracyImprovementMeters &&
    elapsedMs >= 2000
  ) {
    return {
      shouldPublish: true,
      reason: 'accuracy_improved',
      distanceMeters,
    }
  }

  if (elapsedMs < minBurstIntervalMs) {
    return {
      shouldPublish: false,
      reason: 'throttled',
      distanceMeters,
    }
  }

  if (distanceMeters >= minDisplacementMeters) {
    return {
      shouldPublish: true,
      reason: 'displacement',
      distanceMeters,
    }
  }

  if (elapsedMs >= maxHeartbeatIntervalMs) {
    return {
      shouldPublish: true,
      reason: 'heartbeat',
      distanceMeters,
    }
  }

  return {
    shouldPublish: false,
    reason: 'throttled',
    distanceMeters,
  }
}

export function mapGeolocationErrorMessage(input: {
  code: number
  secureOrigin: boolean
}): string {
  if (!input.secureOrigin) {
    return 'Device GPS requires HTTPS (or localhost). Open this app over HTTPS on Android/mobile to allow location access.'
  }
  switch (input.code) {
    case 1:
      return 'Location permission was denied. Enable location access in your browser settings and retry.'
    case 2:
      return 'Device GPS position is currently unavailable. Move outdoors or enable device location services.'
    case 3:
      return 'GPS fix timed out before reaching target accuracy. Retry or pick the spot on the map.'
    default:
      return 'Could not read device GPS coordinates.'
  }
}

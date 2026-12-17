import {
  isSecureOriginHostname,
  mapGeolocationErrorMessage,
  type GpsPermissionState,
} from '../utils/gpsRules.ts'

export {
  getExternalNavigationUrls,
  reverseGeocodeCoordinates,
} from '../integrations/osm/nominatim.ts'
export {
  assessGpsAccuracy,
  formatDistance,
  haversineDistanceMeters,
  isValidCoordinates,
  shouldPublishWorkerLocationUpdate,
  type GpsCoordinateSample,
  type GpsPermissionState,
  type WorkerPublishDecision,
} from '../utils/gpsRules.ts'

export interface DeviceGpsPosition {
  latitude: number
  longitude: number
  accuracyMeters: number
  heading: number | null
  speedMps: number | null
  timestamp: string
  timestampMs: number
}

const activeWatchIds = new Set<number>()
const workerTrackingStoppers = new Set<() => Promise<void> | void>()

export function registerWorkerTrackingStopper(
  stopper: () => Promise<void> | void,
): () => void {
  workerTrackingStoppers.add(stopper)
  return () => {
    workerTrackingStoppers.delete(stopper)
  }
}

export async function stopActiveWorkerLocationTracking(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    for (const watchId of activeWatchIds) {
      navigator.geolocation.clearWatch(watchId)
    }
  }
  activeWatchIds.clear()

  const stoppers = Array.from(workerTrackingStoppers)
  await Promise.allSettled(stoppers.map((fn) => Promise.resolve(fn())))
}

export function isSecureLocationOrigin(): boolean {
  if (typeof window === 'undefined') return true
  return isSecureOriginHostname(window.isSecureContext, window.location.hostname)
}

export function isGeolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator
}

export async function getLocationPermissionState(): Promise<GpsPermissionState> {
  if (!isGeolocationSupported()) {
    return 'unsupported'
  }
  if (!navigator.permissions?.query) {
    return 'prompt'
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' })
    return status.state
  } catch {
    return 'prompt'
  }
}

export function subscribeLocationPermissionChanges(
  onChange: (state: GpsPermissionState) => void,
): () => void {
  if (!isGeolocationSupported() || !navigator.permissions?.query) {
    return () => {}
  }
  let cancelled = false
  let cleanup: (() => void) | undefined

  void navigator.permissions
    .query({ name: 'geolocation' })
    .then((status) => {
      if (cancelled) return
      onChange(status.state)
      const handler = () => onChange(status.state)
      status.addEventListener('change', handler)
      cleanup = () => status.removeEventListener('change', handler)
    })
    .catch(() => {
      // Permissions API unsupported or blocked in this browser
    })

  return () => {
    cancelled = true
    cleanup?.()
  }
}

function mapGeolocationError(error: GeolocationPositionError): Error {
  return new Error(
    mapGeolocationErrorMessage({
      code: error.code,
      secureOrigin: isSecureLocationOrigin(),
    }),
  )
}

function toDeviceGpsPosition(position: GeolocationPosition): DeviceGpsPosition {
  const tsMs =
    typeof position.timestamp === 'number' && Number.isFinite(position.timestamp)
      ? position.timestamp
      : Date.now()
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: Math.round(position.coords.accuracy),
    heading:
      typeof position.coords.heading === 'number' &&
      !Number.isNaN(position.coords.heading)
        ? position.coords.heading
        : null,
    speedMps:
      typeof position.coords.speed === 'number' && !Number.isNaN(position.coords.speed)
        ? position.coords.speed
        : null,
    timestamp: new Date(tsMs).toISOString(),
    timestampMs: tsMs,
  }
}

export function getCurrentDevicePosition(): Promise<DeviceGpsPosition> {
  return new Promise((resolve, reject) => {
    if (!isGeolocationSupported()) {
      reject(new Error('Geolocation is not supported in this browser.'))
      return
    }
    if (!isSecureLocationOrigin()) {
      reject(
        new Error(
          'Device GPS requires an HTTPS connection on mobile devices. Use HTTPS or localhost.',
        ),
      )
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toDeviceGpsPosition(position)),
      (error) => reject(mapGeolocationError(error)),
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    )
  })
}

export function startConsentLocationWatch(
  onPosition: (position: DeviceGpsPosition) => void,
  onError: (error: Error) => void,
): () => void {
  if (!isGeolocationSupported()) {
    onError(new Error('Geolocation is not supported in this browser.'))
    return () => {}
  }
  if (!isSecureLocationOrigin()) {
    onError(
      new Error(
        'Live GPS sharing requires an HTTPS connection on mobile devices. Use HTTPS or localhost.',
      ),
    )
    return () => {}
  }

  let closed = false
  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (!closed) onPosition(toDeviceGpsPosition(position))
    },
    (error) => {
      if (!closed) onError(mapGeolocationError(error))
    },
    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 3000,
    },
  )
  activeWatchIds.add(watchId)

  return () => {
    if (closed) return
    closed = true
    activeWatchIds.delete(watchId)
    navigator.geolocation.clearWatch(watchId)
  }
}

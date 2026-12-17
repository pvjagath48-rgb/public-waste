export const osmTileUrl = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
export const osmAttribution = '&copy; OpenStreetMap contributors'

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<string> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse')
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('lat', String(latitude))
  url.searchParams.set('lon', String(longitude))
  url.searchParams.set('zoom', '18')
  url.searchParams.set('addressdetails', '1')

  const response = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw new Error('Reverse geocoding service is temporarily unavailable.')
  }
  const payload = (await response.json()) as {
    display_name?: string
    address?: Record<string, string | undefined>
  }
  if (payload.display_name) return payload.display_name
  const parts = Object.values(payload.address ?? {}).filter(Boolean)
  if (parts.length > 0) return parts.join(', ')
  throw new Error('No street address was found for these coordinates.')
}

export function getExternalNavigationUrls(
  destLat: number,
  destLng: number,
  originLat?: number | null,
  originLng?: number | null,
): { googleMapsUrl: string; openStreetMapUrl: string } {
  const google = new URL('https://www.google.com/maps/dir/')
  google.searchParams.set('api', '1')
  google.searchParams.set('destination', `${destLat},${destLng}`)
  if (originLat != null && originLng != null) {
    google.searchParams.set('origin', `${originLat},${originLng}`)
  }
  google.searchParams.set('travelmode', 'driving')

  const osm = new URL('https://www.openstreetmap.org/directions')
  if (originLat != null && originLng != null) {
    osm.searchParams.set('route', `${originLat},${originLng};${destLat},${destLng}`)
  } else {
    osm.searchParams.set('to', `${destLat},${destLng}`)
  }

  return {
    googleMapsUrl: google.toString(),
    openStreetMapUrl: osm.toString(),
  }
}

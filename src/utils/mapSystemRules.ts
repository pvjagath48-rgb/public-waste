import { haversineDistanceMeters } from './gpsRules.ts'

export type ComplaintMarkerTone = 'citizen' | 'worker' | 'admin' | 'bin' | 'urgent'

export interface ComplaintLegendItem {
  status: string
  label: string
  color: string
}

export const COMPLAINT_MARKER_COLORS: Record<string, string> = {
  submitted: '#2563eb', // Blue
  under_review: '#f97316', // Orange
  verified: '#f97316', // Orange (Verified / Review stage)
  assigned: '#7c3aed', // Purple
  in_progress: '#eab308', // Yellow
  resolved: '#16a34a', // Green
  rejected: '#dc2626', // Red
  reopened: '#db2777', // Magenta-Rose
  cancelled: '#dc2626', // Red
}

export const COMPLAINT_MARKER_LEGEND: ComplaintLegendItem[] = [
  { status: 'submitted', label: 'Submitted', color: '#2563eb' },
  { status: 'under_review', label: 'Under Review / Verified', color: '#f97316' },
  { status: 'assigned', label: 'Assigned', color: '#7c3aed' },
  { status: 'in_progress', label: 'In Progress', color: '#eab308' },
  { status: 'resolved', label: 'Resolved', color: '#16a34a' },
  { status: 'rejected', label: 'Rejected / Reopened', color: '#dc2626' },
]

export function getComplaintStatusLabel(status?: string): string {
  switch (status) {
    case 'submitted':
      return 'Submitted'
    case 'under_review':
      return 'Under Review'
    case 'verified':
      return 'Under Review'
    case 'assigned':
      return 'Assigned'
    case 'in_progress':
      return 'In Progress'
    case 'resolved':
      return 'Resolved'
    case 'rejected':
      return 'Rejected'
    case 'reopened':
      return 'Reopened'
    case 'cancelled':
      return 'Cancelled'
    default:
      return status ? status.replaceAll('_', ' ') : 'Location'
  }
}

export function getMapMarkerColor(input: {
  status?: string
  tone?: ComplaintMarkerTone
}): string {
  if (input.status && input.status in COMPLAINT_MARKER_COLORS) {
    return COMPLAINT_MARKER_COLORS[input.status]!
  }
  switch (input.tone) {
    case 'worker':
      return '#15803d'
    case 'citizen':
      return '#0d9488'
    case 'bin':
      return '#0284c7'
    case 'urgent':
      return '#dc2626'
    default:
      return '#2563eb'
  }
}

export interface WardFilterable {
  id: string
  ward_number: number
  ward_name: string
  ward_code?: string | null
  description?: string | null
}

export function filterWardsByQuery<T extends WardFilterable>(
  wards: readonly T[],
  wardQuery: string,
  selectedWardId?: string,
): T[] {
  const q = wardQuery.trim().toLowerCase()
  return wards.filter((w) => {
    if (selectedWardId && w.id !== selectedWardId) return false
    if (!q) return true
    const haystack = [
      String(w.ward_number),
      `ward ${w.ward_number}`,
      w.ward_name,
      w.ward_code ?? '',
      w.description ?? '',
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
}

export interface NearbyPointCandidate {
  id: string
  ward_id: string
  latitude: number | null
  longitude: number | null
}

export function rankNearbyCollectionPoints<T extends NearbyPointCandidate>(
  points: readonly T[],
  reference?: { latitude: number; longitude: number } | null,
  maxCount = 12,
): Array<T & { distanceMeters: number | null }> {
  const mapped = points
    .filter((p) => p.latitude !== null && p.longitude !== null)
    .map((p) => ({
      ...p,
      distanceMeters: reference
        ? Math.round(
            haversineDistanceMeters(
              reference.latitude,
              reference.longitude,
              p.latitude!,
              p.longitude!,
            ),
          )
        : null,
    }))

  if (reference) {
    mapped.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
  }

  return mapped.slice(0, maxCount)
}

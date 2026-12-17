import { LocateFixed, Navigation, RefreshCw, Search, Trash2, ZoomIn } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  assessGpsAccuracy,
  formatDistance,
  getCurrentDevicePosition,
  getExternalNavigationUrls,
  type DeviceGpsPosition,
} from '../../services/gpsService.ts'
import type { SmartBinRecord, WardRecord, WorkerLiveLocation } from '../../types/waste.ts'
import {
  filterWardsByQuery,
  rankNearbyCollectionPoints,
} from '../../utils/mapSystemRules.ts'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { EmptyState } from '../ui/EmptyState.tsx'
import { ErrorState } from '../ui/ErrorState.tsx'
import { SelectField } from '../ui/SelectField.tsx'
import { StatusBadge } from '../ui/StatusBadge.tsx'
import { TextField } from '../ui/TextField.tsx'
import { ComplaintLocationMap, type MapPoint } from './LocationMaps.tsx'

export interface InteractiveComplaintPin {
  id: string
  complaintNumber: string
  title: string
  wardId: string
  wardLabel: string
  address?: string | null
  status: string
  latitude: number | null
  longitude: number | null
  accuracyMeters?: number | null
  createdAt?: string
  actionLabel?: string
  onAction?: () => void
}

interface WardInteractiveMapWorkspaceProps {
  roleMode: 'admin' | 'ward_admin' | 'citizen' | 'worker'
  wards: WardRecord[]
  complaints: InteractiveComplaintPin[]
  smartBins: SmartBinRecord[]
  workerLocations?: WorkerLiveLocation[]
  selectedWardId: string
  onSelectedWardIdChange: (wardId: string) => void
  statusFilter: string
  onStatusFilterChange: (status: string) => void
  routePolyline?: Array<[number, number]>
  workerSelfLocation?: DeviceGpsPosition | null
  loading?: boolean
  error?: string | null
  onRefresh: () => void
  onSelectCollectionPointForReport?: (binCode: string) => void
  title?: string
  subtitle?: string
}

export function WardInteractiveMapWorkspace({
  roleMode,
  wards,
  complaints,
  smartBins,
  workerLocations = [],
  selectedWardId,
  onSelectedWardIdChange,
  statusFilter,
  onStatusFilterChange,
  routePolyline = [],
  workerSelfLocation = null,
  loading = false,
  error = null,
  onRefresh,
  onSelectCollectionPointForReport,
  title,
  subtitle,
}: WardInteractiveMapWorkspaceProps) {
  const [wardQuery, setWardQuery] = useState('')
  const [complaintQuery, setComplaintQuery] = useState('')
  const [workerFilter, setWorkerFilter] = useState('all')
  const [showAccuracyCircles, setShowAccuracyCircles] = useState(true)
  const [showBins, setShowBins] = useState(true)
  const [focusTrigger, setFocusTrigger] = useState(0)

  const [capturedLocation, setCapturedLocation] = useState<DeviceGpsPosition | null>(null)
  const [gpsLoading, setGpsLoading] = useState(false)
  const [gpsError, setGpsError] = useState<string | null>(null)

  const activeUserLocation = workerSelfLocation ?? capturedLocation

  const searchedWards = useMemo(
    () => filterWardsByQuery(wards, wardQuery),
    [wardQuery, wards],
  )

  const visibleWards = useMemo(
    () => filterWardsByQuery(wards, wardQuery, selectedWardId || undefined),
    [selectedWardId, wardQuery, wards],
  )

  const visibleWardIdSet = useMemo(
    () => new Set(visibleWards.map((w) => w.id)),
    [visibleWards],
  )

  const wardLabelById = useMemo(
    () => new Map(wards.map((w) => [w.id, `Ward ${w.ward_number} · ${w.ward_name}`])),
    [wards],
  )

  const filteredComplaints = useMemo(() => {
    const q = complaintQuery.trim().toLowerCase()
    return complaints.filter((c) => {
      if (c.latitude === null || c.longitude === null) return false
      if (selectedWardId && c.wardId !== selectedWardId) return false
      if (!selectedWardId && wardQuery.trim() && !visibleWardIdSet.has(c.wardId)) {
        return false
      }
      if (statusFilter !== 'all' && c.status !== statusFilter) return false
      if (!q) return true
      const haystack = [
        c.complaintNumber,
        c.title,
        c.wardLabel,
        c.address ?? '',
        c.status,
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [
    complaintQuery,
    complaints,
    selectedWardId,
    statusFilter,
    visibleWardIdSet,
    wardQuery,
  ])

  const filteredWorkers = useMemo(() => {
    if (roleMode === 'citizen' || roleMode === 'worker') return []
    if (workerFilter === 'none') return []
    return workerLocations.filter((wl) => {
      if (wl.latitude === null || wl.longitude === null) return false
      if (selectedWardId && wl.ward_id !== selectedWardId) return false
      if (
        !selectedWardId &&
        wardQuery.trim() &&
        (!wl.ward_id || !visibleWardIdSet.has(wl.ward_id))
      ) {
        return false
      }
      if (workerFilter !== 'all' && wl.worker_id !== workerFilter) return false
      return true
    })
  }, [
    roleMode,
    selectedWardId,
    visibleWardIdSet,
    wardQuery,
    workerFilter,
    workerLocations,
  ])

  const filteredBins = useMemo(() => {
    if (!showBins) return []
    return smartBins.filter((b) => {
      if (b.latitude === null || b.longitude === null) return false
      if (selectedWardId && b.ward_id !== selectedWardId) return false
      if (!selectedWardId && wardQuery.trim() && !visibleWardIdSet.has(b.ward_id)) {
        return false
      }
      return true
    })
  }, [selectedWardId, showBins, smartBins, visibleWardIdSet, wardQuery])

  const nearbyPoints = useMemo(
    () =>
      rankNearbyCollectionPoints(
        filteredBins,
        activeUserLocation
          ? {
              latitude: activeUserLocation.latitude,
              longitude: activeUserLocation.longitude,
            }
          : null,
        8,
      ),
    [activeUserLocation, filteredBins],
  )

  const mapPoints = useMemo<MapPoint[]>(() => {
    const pts: MapPoint[] = []

    if (activeUserLocation) {
      pts.push({
        id: 'self-gps-position',
        latitude: activeUserLocation.latitude,
        longitude: activeUserLocation.longitude,
        title: roleMode === 'worker' ? 'Your Live GPS Position' : 'Your Current Location',
        description: `Accuracy: ${assessGpsAccuracy(activeUserLocation.accuracyMeters).label}`,
        accuracyMeters: activeUserLocation.accuracyMeters,
        updatedAt: activeUserLocation.timestamp,
        tone: roleMode === 'worker' ? 'worker' : 'citizen',
      })
    }

    for (const c of filteredComplaints) {
      pts.push({
        id: `c-${c.id}`,
        latitude: c.latitude!,
        longitude: c.longitude!,
        title: `${c.complaintNumber} · ${c.title}`,
        wardLabel: c.wardLabel,
        description: c.address ?? undefined,
        status: c.status,
        accuracyMeters: c.accuracyMeters ?? null,
        updatedAt: c.createdAt,
        actionLabel: c.actionLabel,
        onAction: c.onAction,
        showNavigateLink:
          roleMode === 'worker' || roleMode === 'admin' || roleMode === 'ward_admin',
      })
    }

    for (const wl of filteredWorkers) {
      const wardLabel = wl.ward_id ? wardLabelById.get(wl.ward_id) : undefined
      pts.push({
        id: `w-${wl.worker_id}`,
        latitude: wl.latitude!,
        longitude: wl.longitude!,
        title: `Worker: ${wl.worker_name} (${wl.employee_number})`,
        wardLabel,
        description: 'Consent-gated live GPS sharing active',
        accuracyMeters: wl.accuracy_meters,
        updatedAt: wl.last_updated_at,
        tone: 'worker',
      })
    }

    for (const b of filteredBins) {
      pts.push({
        id: `b-${b.id}`,
        latitude: b.latitude!,
        longitude: b.longitude!,
        title: `Collection Point · Bin ${b.bin_code}`,
        wardLabel: wardLabelById.get(b.ward_id),
        description: `${b.location_name} (${b.bin_type} · ${b.fill_level_percent ?? '—'}% full)`,
        tone: 'bin',
        actionLabel: onSelectCollectionPointForReport ? 'Report issue at bin' : undefined,
        onAction: onSelectCollectionPointForReport
          ? () => onSelectCollectionPointForReport(b.bin_code)
          : undefined,
        showNavigateLink: true,
      })
    }

    return pts
  }, [
    activeUserLocation,
    filteredBins,
    filteredComplaints,
    filteredWorkers,
    onSelectCollectionPointForReport,
    roleMode,
    wardLabelById,
  ])

  async function handleDetectMyLocation() {
    setGpsError(null)
    setGpsLoading(true)
    try {
      const pos = await getCurrentDevicePosition()
      setCapturedLocation(pos)
      setFocusTrigger((v) => v + 1)
    } catch (err) {
      setGpsError(
        err instanceof Error ? err.message : 'Unable to detect device GPS location.',
      )
    } finally {
      setGpsLoading(false)
    }
  }

  return (
    <div className="grid gap-5">
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">INTERACTIVE WARD-WISE GIS MAP</p>
            <h2 className="font-display text-ink mt-1 text-lg font-semibold">
              {title ?? 'Interactive Waste & Ward Map'}
            </h2>
            {subtitle && <p className="text-muted mt-0.5 text-xs">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {roleMode !== 'worker' && (
              <Button
                leadingIcon={<LocateFixed aria-hidden="true" size={15} />}
                loading={gpsLoading}
                onClick={() => void handleDetectMyLocation()}
                size="sm"
                type="button"
                variant="secondary"
              >
                Use My Current Location
              </Button>
            )}
            <Button
              leadingIcon={<ZoomIn aria-hidden="true" size={15} />}
              onClick={() => setFocusTrigger((v) => v + 1)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Fit Map View
            </Button>
            <Button
              leadingIcon={<RefreshCw aria-hidden="true" size={15} />}
              onClick={onRefresh}
              size="sm"
              type="button"
              variant="secondary"
            >
              Refresh Map
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField
            label="Search by ward"
            onChange={(e) => setWardQuery(e.currentTarget.value)}
            placeholder="Ward #, name, or code"
            value={wardQuery}
          />
          <SelectField
            label="Select ward"
            onChange={(e) => {
              onSelectedWardIdChange(e.currentTarget.value)
              setFocusTrigger((v) => v + 1)
            }}
            options={[
              {
                label:
                  roleMode === 'ward_admin'
                    ? 'All assigned wards'
                    : roleMode === 'worker'
                      ? 'Assigned ward'
                      : 'All wards',
                value: '',
              },
              ...searchedWards.map((w) => ({
                label: `Ward ${w.ward_number} · ${w.ward_name}`,
                value: w.id,
              })),
            ]}
            value={selectedWardId}
          />
          <TextField
            label="Search by complaint"
            onChange={(e) => setComplaintQuery(e.currentTarget.value)}
            placeholder="Complaint #, title, or street"
            value={complaintQuery}
          />
          <SelectField
            label="Complaint status"
            onChange={(e) => onStatusFilterChange(e.currentTarget.value)}
            options={[
              { label: 'All complaint statuses', value: 'all' },
              { label: 'Submitted (Blue)', value: 'submitted' },
              { label: 'Under Review (Orange)', value: 'under_review' },
              { label: 'Verified (Orange)', value: 'verified' },
              { label: 'Assigned (Purple)', value: 'assigned' },
              { label: 'In Progress (Yellow)', value: 'in_progress' },
              { label: 'Resolved (Green)', value: 'resolved' },
              { label: 'Rejected (Red)', value: 'rejected' },
              { label: 'Reopened (Rose)', value: 'reopened' },
            ]}
            value={statusFilter}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            {(roleMode === 'admin' || roleMode === 'ward_admin') && (
              <SelectField
                aria-label="Filter worker locations"
                label="Worker locations filter"
                onChange={(e) => setWorkerFilter(e.currentTarget.value)}
                options={[
                  { label: 'Show authorized active workers', value: 'all' },
                  { label: 'Hide worker locations', value: 'none' },
                  ...workerLocations.map((wl) => ({
                    label: `${wl.worker_name} (${wl.employee_number})`,
                    value: wl.worker_id,
                  })),
                ]}
                value={workerFilter}
              />
            )}
            <label className="text-mist inline-flex cursor-pointer items-center gap-2 pt-4">
              <input
                checked={showAccuracyCircles}
                onChange={(e) => setShowAccuracyCircles(e.currentTarget.checked)}
                type="checkbox"
              />
              GPS accuracy circles
            </label>
            <label className="text-mist inline-flex cursor-pointer items-center gap-2 pt-4">
              <input
                checked={showBins}
                onChange={(e) => setShowBins(e.currentTarget.checked)}
                type="checkbox"
              />
              Nearby collection points
            </label>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <StatusBadge tone="neutral">{visibleWards.length} wards</StatusBadge>
            <StatusBadge tone="info">{filteredComplaints.length} complaints</StatusBadge>
            {(roleMode === 'admin' || roleMode === 'ward_admin') && (
              <StatusBadge tone="success">{filteredWorkers.length} workers</StatusBadge>
            )}
            <StatusBadge tone="neutral">
              {filteredBins.length} collection points
            </StatusBadge>
          </div>
        </div>

        {gpsError && (
          <p className="text-danger text-xs" role="alert">
            {gpsError}
          </p>
        )}

        {activeUserLocation && (
          <div className="border-neon/25 bg-abyss flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs">
            <span>
              <strong>Active GPS:</strong> {activeUserLocation.latitude.toFixed(6)},{' '}
              {activeUserLocation.longitude.toFixed(6)} (±
              {Math.round(activeUserLocation.accuracyMeters)} m)
            </span>
            <span className="text-muted">
              Click any ward polygon or marker pin for full details
            </span>
          </div>
        )}
      </Card>

      {error && <ErrorState description={error} />}

      {loading ? (
        <Card>
          <p className="text-muted py-12 text-center text-sm">
            Loading ward boundaries and map markers…
          </p>
        </Card>
      ) : (
        <Card>
          <ComplaintLocationMap
            focusTrigger={focusTrigger}
            heightClass="h-96 sm:h-[30rem]"
            onSelectWard={(wardId) => {
              onSelectedWardIdChange(selectedWardId === wardId ? '' : wardId)
              setFocusTrigger((v) => v + 1)
            }}
            points={mapPoints}
            routePolyline={routePolyline}
            selectedWardId={selectedWardId || undefined}
            showAccuracyCircles={showAccuracyCircles}
            wards={visibleWards}
          />
        </Card>
      )}

      {showBins && (
        <Card className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-ink flex items-center gap-2 text-base font-semibold">
                <Trash2 aria-hidden="true" className="text-neon" size={16} />
                Nearby Waste Collection Points ({nearbyPoints.length})
              </h3>
              <p className="text-muted mt-0.5 text-xs">
                {activeUserLocation
                  ? 'Sorted by straight-line GPS distance from your current location.'
                  : 'Use My Current Location to sort municipal bins and collection points by distance.'}
              </p>
            </div>
            {searchedWards.length > 0 && selectedWardId && (
              <Button
                leadingIcon={<Search aria-hidden="true" size={14} />}
                onClick={() => {
                  onSelectedWardIdChange('')
                  setFocusTrigger((v) => v + 1)
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                Show all permitted wards
              </Button>
            )}
          </div>

          {nearbyPoints.length === 0 ? (
            <EmptyState
              description="No mapped collection bins matched your current ward filter."
              title="No nearby collection points mapped"
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {nearbyPoints.map((bin) => {
                const nav = getExternalNavigationUrls(
                  bin.latitude!,
                  bin.longitude!,
                  activeUserLocation?.latitude,
                  activeUserLocation?.longitude,
                )
                return (
                  <div
                    className="border-line bg-abyss grid gap-1.5 rounded-xl border p-3 text-xs"
                    key={bin.id}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink font-semibold">{bin.bin_code}</span>
                      {bin.distanceMeters !== null ? (
                        <StatusBadge tone="info">
                          {formatDistance(bin.distanceMeters)}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">{bin.bin_type}</StatusBadge>
                      )}
                    </div>
                    <p className="text-mist truncate">{bin.location_name}</p>
                    <p className="text-muted">
                      {wardLabelById.get(bin.ward_id) ?? 'Municipal ward'} · Fill:{' '}
                      {bin.fill_level_percent ?? '—'}%
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      <a
                        className="text-neon hover:text-ink inline-flex items-center gap-1 font-semibold"
                        href={nav.googleMapsUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <Navigation aria-hidden="true" size={12} />
                        Directions
                      </a>
                      {onSelectCollectionPointForReport && (
                        <button
                          className="font-semibold text-sky-600 hover:underline"
                          onClick={() => onSelectCollectionPointForReport(bin.bin_code)}
                          type="button"
                        >
                          Report bin
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

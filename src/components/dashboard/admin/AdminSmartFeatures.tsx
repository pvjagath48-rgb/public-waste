import {
  Activity,
  Download,
  LocateFixed,
  MapPinned,
  Navigation,
  QrCode,
  Radio,
  Route,
  Trash2,
} from 'lucide-react'
import {
  buildBinReportUrl,
  generateBinQrDataUrl,
} from '../../../integrations/qr/binQr.ts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import { subscribeToAuthorizedTable } from '../../../services/citizenService.ts'
import {
  listLiveWorkerLocations,
  listSmartBins,
  recordSmartBinTelemetry,
  saveSmartBin,
  type AdminWard,
} from '../../../services/adminService.ts'
import {
  listAdminComplaints,
  type AdminComplaintRow,
  type WorkflowStatus,
  workflowStatuses,
} from '../../../services/complaintWorkflowService.ts'
import {
  assessGpsAccuracy,
  formatDistance,
  getCurrentDevicePosition,
  isSecureLocationOrigin,
} from '../../../services/gpsService.ts'
import type { SmartBinRecord, WorkerLiveLocation } from '../../../types/waste.ts'
import {
  optimizeCollectionRoute,
  type RouteStop,
} from '../../../utils/routeOptimization.ts'
import { buildSmartInsights } from '../../../utils/smartInsights.ts'
import {
  ComplaintLocationMap,
  LocationPickerMap,
  type MapPoint,
} from '../../maps/LocationMaps.tsx'
import {
  WardInteractiveMapWorkspace,
  type InteractiveComplaintPin,
} from '../../maps/WardInteractiveMapWorkspace.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'

export function AdminLiveMapAndRoutes({
  wards,
  initialMode = 'map',
  isSuperAdmin = true,
}: {
  wards: AdminWard[] | null
  initialMode?: 'map' | 'routes'
  isSuperAdmin?: boolean
}) {
  const [selectedWardId, setSelectedWardId] = useState('')
  const [statusFilter, setStatusFilter] = useState<WorkflowStatus | 'all'>('all')
  const [complaints, setComplaints] = useState<AdminComplaintRow[]>([])
  const [workerLocations, setWorkerLocations] = useState<WorkerLiveLocation[]>([])
  const [smartBins, setSmartBins] = useState<SmartBinRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  const [startLat, setStartLat] = useState<number | null>(null)
  const [startLng, setStartLng] = useState<number | null>(null)
  const [mode, setMode] = useState<'map' | 'routes'>(initialMode)

  useEffect(() => {
    let active = true
    void Promise.all([
      listAdminComplaints({
        search: '',
        status: statusFilter,
        categoryId: '',
        wardId: selectedWardId,
        priority: 'all',
        dateFrom: '',
        dateTo: '',
        offset: 0,
        limit: 100,
      }),
      listLiveWorkerLocations(),
      listSmartBins(),
    ])
      .then(([compRes, workerLocs, bins]) => {
        if (!active) return
        setComplaints(compRes.complaints)
        setWorkerLocations(workerLocs)
        setSmartBins(bins)
        setError(null)
      })
      .catch((err: unknown) => {
        if (active) setError(getFriendlyAuthError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [revision, selectedWardId, statusFilter])

  useEffect(() => {
    const unsub1 = subscribeToAuthorizedTable(
      'admin-live-worker-gps',
      'worker_locations',
      () => setRevision((v) => v + 1),
    )
    const unsub2 = subscribeToAuthorizedTable('admin-live-complaints', 'complaints', () =>
      setRevision((v) => v + 1),
    )
    const unsub3 = subscribeToAuthorizedTable('admin-live-bins', 'smart_bins', () =>
      setRevision((v) => v + 1),
    )
    return () => {
      unsub1()
      unsub2()
      unsub3()
    }
  }, [])

  const visibleWards = useMemo(
    () =>
      selectedWardId
        ? (wards ?? []).filter((w) => w.id === selectedWardId)
        : (wards ?? []),
    [selectedWardId, wards],
  )

  const visibleWorkerLocations = useMemo(
    () =>
      workerLocations.filter(
        (wl) =>
          wl.latitude !== null &&
          wl.longitude !== null &&
          (!selectedWardId || wl.ward_id === selectedWardId),
      ),
    [selectedWardId, workerLocations],
  )

  const visibleBins = useMemo(
    () =>
      smartBins.filter(
        (b) =>
          b.latitude !== null &&
          b.longitude !== null &&
          (!selectedWardId || b.ward_id === selectedWardId),
      ),
    [selectedWardId, smartBins],
  )

  const wardLabelById = useMemo(
    () =>
      new Map((wards ?? []).map((w) => [w.id, `Ward ${w.ward_number} · ${w.ward_name}`])),
    [wards],
  )

  const mappedComplaints = useMemo(
    () => complaints.filter((c) => c.latitude !== null && c.longitude !== null),
    [complaints],
  )

  const interactiveComplaintPins = useMemo<InteractiveComplaintPin[]>(
    () =>
      mappedComplaints.map((c) => ({
        id: c.id,
        complaintNumber: c.complaint_number,
        title: c.title,
        wardId: c.ward_id,
        wardLabel: `Ward ${c.ward_number} · ${c.ward_name}`,
        address: c.address,
        status: c.status,
        latitude: c.latitude,
        longitude: c.longitude,
        accuracyMeters: c.location_accuracy_m,
        createdAt: c.created_at,
      })),
    [mappedComplaints],
  )

  const mapPoints = useMemo<MapPoint[]>(() => {
    const complaintPoints: MapPoint[] = mappedComplaints.map((c) => ({
      id: `c-${c.id}`,
      latitude: c.latitude!,
      longitude: c.longitude!,
      title: `${c.complaint_number} · ${c.title}`,
      description: `${c.ward_number} · ${c.ward_name} · ${c.address ?? ''}`,
      status: c.status,
      accuracyMeters: c.location_accuracy_m,
      updatedAt: c.created_at,
      tone: c.priority === 'urgent' ? 'urgent' : 'admin',
    }))

    const workerPoints: MapPoint[] = visibleWorkerLocations.map((wl) => {
      const wardLabel = wl.ward_id ? wardLabelById.get(wl.ward_id) : null
      return {
        id: `w-${wl.worker_id}`,
        latitude: wl.latitude!,
        longitude: wl.longitude!,
        title: `Worker: ${wl.worker_name} (${wl.employee_number})`,
        description: wardLabel
          ? `${wardLabel} · Consent-gated live GPS`
          : 'Consent-gated live GPS sharing active',
        accuracyMeters: wl.accuracy_meters,
        updatedAt: wl.last_updated_at,
        tone: 'worker',
      }
    })

    const binPoints: MapPoint[] = visibleBins.map((b) => ({
      id: `b-${b.id}`,
      latitude: b.latitude!,
      longitude: b.longitude!,
      title: `Bin ${b.bin_code} (${b.fill_level_percent ?? '—'}% full)`,
      description: `${b.location_name} · ${b.sensor_status}`,
      tone: 'bin',
    }))

    return [...complaintPoints, ...workerPoints, ...binPoints]
  }, [mappedComplaints, visibleBins, visibleWorkerLocations, wardLabelById])

  const routeStops = useMemo<RouteStop[]>(() => {
    const openComplaints: RouteStop[] = complaints
      .filter(
        (c) =>
          c.latitude !== null &&
          c.longitude !== null &&
          ['submitted', 'verified', 'assigned', 'in_progress'].includes(c.status),
      )
      .map((c) => ({
        id: c.id,
        label: `${c.complaint_number} · ${c.title}`,
        kind: 'complaint',
        latitude: c.latitude!,
        longitude: c.longitude!,
        priority: c.priority,
        detail: c.address ?? `${c.ward_number} · ${c.ward_name}`,
      }))

    const highBins: RouteStop[] = visibleBins
      .filter((b) => (b.fill_level_percent ?? 0) >= 75)
      .map((b) => ({
        id: b.id,
        label: `Smart Bin ${b.bin_code} (${b.fill_level_percent}%)`,
        kind: 'smart_bin',
        latitude: b.latitude!,
        longitude: b.longitude!,
        priority: (b.fill_level_percent ?? 0) >= 90 ? 'urgent' : 'high',
        detail: b.location_name,
      }))

    return [...openComplaints, ...highBins]
  }, [complaints, visibleBins])

  const optimizedRoute = useMemo(() => {
    const start =
      startLat !== null && startLng !== null
        ? { latitude: startLat, longitude: startLng }
        : undefined
    return optimizeCollectionRoute(routeStops, start)
  }, [routeStops, startLat, startLng])

  const smartInsights = useMemo(
    () => buildSmartInsights(complaints, smartBins),
    [complaints, smartBins],
  )

  async function detectRouteOrigin() {
    try {
      const pos = await getCurrentDevicePosition()
      setStartLat(pos.latitude)
      setStartLng(pos.longitude)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to capture starting GPS.')
    }
  }

  return (
    <div className="grid gap-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">AI-ASSISTED OPERATIONS</p>
            <h2 className="font-display text-ink mt-1 text-lg font-semibold">
              Smart insights
            </h2>
            <p className="text-muted mt-1 text-xs">
              Suggestions are computed from live complaint and smart-bin records.
              Administrators make the final decision.
            </p>
          </div>
          <StatusBadge tone="info">Human review required</StatusBadge>
        </div>
        {smartInsights.length ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {smartInsights.map((insight) => (
              <div
                className="border-line bg-abyss rounded-xl border p-3"
                key={`${insight.kind}-${insight.title}-${insight.detail}`}
              >
                <p className="text-ink text-sm font-semibold">{insight.title}</p>
                <p className="text-muted mt-1 text-xs leading-5">{insight.detail}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted mt-4 text-sm">
            No insight signals are available in the current live data.
          </p>
        )}
      </Card>
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">REAL-TIME GIS & ROUTE OPTIMIZATION</p>
            <h2 className="font-display text-ink mt-1 text-lg font-semibold">
              Ward GPS Map, Live Workers & Route Planner
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              leadingIcon={<MapPinned aria-hidden="true" size={15} />}
              onClick={() => setMode('map')}
              size="sm"
              variant={mode === 'map' ? 'primary' : 'secondary'}
            >
              Live Ward Map
            </Button>
            <Button
              leadingIcon={<Route aria-hidden="true" size={15} />}
              onClick={() => setMode('routes')}
              size="sm"
              variant={mode === 'routes' ? 'primary' : 'secondary'}
            >
              Route Optimizer ({routeStops.length} stops)
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="border-line bg-abyss rounded-xl border p-3 text-xs">
            <span className="text-muted block">Mapped complaints</span>
            <span className="text-ink mt-1 block text-lg font-semibold">
              {complaints.filter((c) => c.latitude !== null).length}
            </span>
          </div>
          <div className="border-line bg-abyss rounded-xl border p-3 text-xs">
            <span className="text-muted block">Authorized live workers</span>
            <span className="text-neon mt-1 block text-lg font-semibold">
              {visibleWorkerLocations.length}
            </span>
          </div>
          <div className="border-line bg-abyss rounded-xl border p-3 text-xs">
            <span className="text-muted block">Mapped smart bins</span>
            <span className="text-ink mt-1 block text-lg font-semibold">
              {visibleBins.length}
            </span>
          </div>
        </div>
      </Card>

      {!isSecureLocationOrigin() && (
        <Card className="border-warning/35 bg-warning/10 p-4 text-xs">
          <p className="text-warning font-semibold">
            HTTPS required for live device GPS on mobile browsers
          </p>
          <p className="text-mist mt-1">
            Worker live GPS telemetry and citizen browser capture require HTTPS in
            production deployments.
          </p>
        </Card>
      )}

      {mode === 'map' ? (
        <WardInteractiveMapWorkspace
          complaints={interactiveComplaintPins}
          error={error}
          loading={loading}
          onRefresh={() => setRevision((v) => v + 1)}
          onSelectedWardIdChange={setSelectedWardId}
          onStatusFilterChange={(next) => setStatusFilter(next as WorkflowStatus | 'all')}
          roleMode={isSuperAdmin ? 'admin' : 'ward_admin'}
          selectedWardId={selectedWardId}
          smartBins={smartBins}
          statusFilter={statusFilter}
          subtitle={
            isSuperAdmin
              ? 'Super Admin municipal map across all configured wards, complaints, consent-gated workers, and collection points.'
              : 'Ward Admin GIS map restricted strictly to your assigned wards, local complaints, workers, and bins.'
          }
          title={
            isSuperAdmin ? 'Municipal Live Ward Map' : 'Assigned Ward Operations Map'
          }
          wards={wards ?? []}
          workerLocations={workerLocations}
        />
      ) : (
        <>
          <Card className="grid gap-4 sm:grid-cols-3">
            <SelectField
              label="Filter by ward"
              onChange={(e) => setSelectedWardId(e.currentTarget.value)}
              options={[
                { label: 'All permitted wards', value: '' },
                ...(wards ?? []).map((w) => ({
                  label: `Ward ${w.ward_number} · ${w.ward_name}`,
                  value: w.id,
                })),
              ]}
              value={selectedWardId}
            />
            <SelectField
              label="Complaint status"
              onChange={(e) =>
                setStatusFilter(e.currentTarget.value as WorkflowStatus | 'all')
              }
              options={[
                { label: 'All statuses', value: 'all' },
                ...workflowStatuses.map((s) => ({
                  label: s.replaceAll('_', ' '),
                  value: s,
                })),
              ]}
              value={statusFilter}
            />
            <div className="flex items-end gap-2">
              <Button
                onClick={() => setRevision((v) => v + 1)}
                size="md"
                variant="secondary"
              >
                Refresh routes
              </Button>
              <Button
                leadingIcon={<LocateFixed aria-hidden="true" size={15} />}
                onClick={() => void detectRouteOrigin()}
                size="md"
                variant="secondary"
              >
                Use my GPS start
              </Button>
            </div>
          </Card>

          {error && <ErrorState description={error} />}

          {loading ? (
            <Card>
              <p className="text-muted py-10 text-center text-sm">
                Loading live GPS route layers…
              </p>
            </Card>
          ) : (
            <Card>
              <ComplaintLocationMap
                heightClass="h-96 sm:h-[30rem]"
                points={mapPoints}
                routePolyline={optimizedRoute.polyline}
                wards={visibleWards}
              />
            </Card>
          )}
        </>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-ink text-base font-semibold">
              Authorized Live Worker Locations (Consent Active)
            </h3>
            <p className="text-muted mt-0.5 text-xs">
              Shows only real, worker-consented device coordinates in your ward scope. No
              positions are simulated or retained when sharing is turned off.
            </p>
          </div>
          <StatusBadge tone={visibleWorkerLocations.length > 0 ? 'success' : 'neutral'}>
            {visibleWorkerLocations.length} active
          </StatusBadge>
        </div>

        {visibleWorkerLocations.length === 0 ? (
          <p className="text-muted mt-3 text-xs">
            No active workers in the selected ward filter are currently sharing live GPS.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleWorkerLocations.map((wl) => {
              const acc = assessGpsAccuracy(wl.accuracy_meters)
              const wardLabel = wl.ward_id
                ? (wardLabelById.get(wl.ward_id) ?? 'Assigned ward')
                : 'Unassigned ward'
              return (
                <div
                  className="border-line bg-abyss rounded-xl border p-3 text-xs"
                  key={wl.worker_id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink font-semibold">{wl.worker_name}</span>
                    <StatusBadge dot tone="success">
                      {wl.employee_number}
                    </StatusBadge>
                  </div>
                  <p className="text-muted mt-1">{wardLabel}</p>
                  <p className="text-mist mt-1.5 font-mono">
                    {wl.latitude?.toFixed(6)}, {wl.longitude?.toFixed(6)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-muted">
                      Accuracy:{' '}
                      {wl.accuracy_meters != null
                        ? `±${Math.round(wl.accuracy_meters)} m`
                        : '—'}
                    </span>
                    <StatusBadge tone={acc.tone}>{acc.label}</StatusBadge>
                  </div>
                  <p className="text-muted mt-1">
                    Last updated: {new Date(wl.last_updated_at).toLocaleString()}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {mappedComplaints.length > 0 && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-ink text-base font-semibold">
              Mapped Complaint Locations & GPS Accuracy ({mappedComplaints.length})
            </h3>
            <span className="text-muted text-xs">
              Real citizen / QR coordinates recorded in PostgreSQL
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mappedComplaints.slice(0, 12).map((c) => {
              const acc = assessGpsAccuracy(c.location_accuracy_m)
              return (
                <div
                  className="border-line bg-abyss rounded-xl border p-3 text-xs"
                  key={c.id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neon font-semibold">{c.complaint_number}</span>
                    <StatusBadge tone="neutral">
                      {c.status.replaceAll('_', ' ')}
                    </StatusBadge>
                  </div>
                  <p className="text-ink mt-1 truncate font-medium">{c.title}</p>
                  <p className="text-muted mt-0.5">
                    Ward {c.ward_number} · {c.ward_name}
                  </p>
                  <p className="text-mist mt-1 font-mono">
                    {c.latitude?.toFixed(6)}, {c.longitude?.toFixed(6)}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-muted">
                      Accuracy:{' '}
                      {c.location_accuracy_m != null
                        ? `±${Math.round(c.location_accuracy_m)} m`
                        : 'Manual pin'}
                    </span>
                    <StatusBadge tone={acc.tone}>{acc.label}</StatusBadge>
                  </div>
                  <p className="text-muted mt-1">
                    Reported: {new Date(c.created_at).toLocaleString()}
                  </p>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {mode === 'routes' && (
        <Card className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-ink text-lg font-semibold">
                Optimized Collection Stop Sequence
              </h3>
              <p className="text-muted mt-1 text-xs">
                Computed via nearest-neighbor + 2-opt path optimization with urgent stop
                weighting over real coordinates.
              </p>
            </div>
            {optimizedRoute.googleMapsMultiStopUrl && (
              <a
                className="border-neon/70 bg-neon text-void inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold"
                href={optimizedRoute.googleMapsMultiStopUrl}
                rel="noreferrer"
                target="_blank"
              >
                <Navigation aria-hidden="true" size={14} />
                Open Multi-Stop Route in Google Maps
              </a>
            )}
          </div>

          {optimizedRoute.stops.length === 0 ? (
            <EmptyState
              description="No open complaints or high-fill smart bins with GPS coordinates match this ward filter."
              title="No stops to optimize"
            />
          ) : (
            <>
              <div className="border-line bg-abyss grid gap-3 rounded-xl border p-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-muted block">Total Stops</span>
                  <span className="text-ink font-semibold">
                    {optimizedRoute.stops.length}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">Total Route Distance</span>
                  <span className="text-neon font-semibold">
                    {formatDistance(optimizedRoute.totalDistanceMeters)}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">Est. Collection Time</span>
                  <span className="text-ink font-semibold">
                    ~{optimizedRoute.estimatedMinutes} mins (20 km/h + 4m/stop)
                  </span>
                </div>
              </div>
              <ol className="grid gap-2">
                {optimizedRoute.stops.map((stop) => (
                  <li
                    className="border-line bg-abyss flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
                    key={`${stop.kind}-${stop.id}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="bg-neon text-void flex size-6 shrink-0 items-center justify-center rounded-full font-bold">
                        {stop.order}
                      </span>
                      <div>
                        <p className="text-ink font-semibold">{stop.label}</p>
                        <p className="text-muted">{stop.detail}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {stop.priority && (
                        <StatusBadge
                          tone={stop.priority === 'urgent' ? 'danger' : 'warning'}
                        >
                          {stop.priority}
                        </StatusBadge>
                      )}
                      <span className="text-mist font-mono">
                        +{formatDistance(stop.legDistanceMeters)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}
        </Card>
      )}
    </div>
  )
}

export function AdminSmartBinsModule({
  wards,
  onChanged,
}: {
  wards: AdminWard[] | null
  onChanged: () => void
}) {
  const [bins, setBins] = useState<SmartBinRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const [binCode, setBinCode] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [sensorModel, setSensorModel] = useState('')
  const [sensorProtocol, setSensorProtocol] = useState('')
  const [wardId, setWardId] = useState('')
  const [locationName, setLocationName] = useState('')
  const [latitude, setLatitude] = useState<number | null>(null)
  const [longitude, setLongitude] = useState<number | null>(null)
  const [binType, setBinType] = useState<SmartBinRecord['bin_type']>('mixed')
  const [capacityLiters, setCapacityLiters] = useState('240')
  const [saving, setSaving] = useState(false)

  const [qrPreviews, setQrPreviews] = useState<Record<string, string>>({})
  const [telemetryFill, setTelemetryFill] = useState<Record<string, string>>({})

  useEffect(() => {
    let active = true
    void listSmartBins()
      .then((rows) => {
        if (active) {
          setBins(rows)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (active) setError(getFriendlyAuthError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [revision])

  useEffect(() => {
    let active = true
    void Promise.all(
      bins.map(async (bin) => {
        const url = buildBinReportUrl(window.location.origin, bin.bin_code)
        const dataUrl = await generateBinQrDataUrl(url)
        return [bin.id, dataUrl] as const
      }),
    ).then((pairs) => {
      if (active) setQrPreviews(Object.fromEntries(pairs))
    })
    return () => {
      active = false
    }
  }, [bins])

  const resetForm = useCallback(() => {
    setEditingId(undefined)
    setBinCode('')
    setDeviceId('')
    setSensorModel('')
    setSensorProtocol('')
    setWardId('')
    setLocationName('')
    setLatitude(null)
    setLongitude(null)
    setBinType('mixed')
    setCapacityLiters('240')
  }, [])

  async function handleSaveBin() {
    setError(null)
    setSaving(true)
    try {
      await saveSmartBin({
        id: editingId,
        binCode,
        deviceId: deviceId || null,
        sensorModel: sensorModel || null,
        sensorProtocol: sensorProtocol || null,
        wardId,
        locationName,
        latitude,
        longitude,
        binType,
        capacityLiters: Number(capacityLiters) || 240,
        isActive: true,
      })
      resetForm()
      setRevision((v) => v + 1)
      onChanged()
    } catch (err) {
      setError(getFriendlyAuthError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleRecordTelemetry(bin: SmartBinRecord) {
    const val = Number(telemetryFill[bin.id] ?? bin.fill_level_percent ?? 0)
    if (Number.isNaN(val) || val < 0 || val > 100) {
      setError('Enter a fill level between 0 and 100%.')
      return
    }
    try {
      await recordSmartBinTelemetry({
        binId: bin.id,
        fillLevelPercent: val,
        batteryPercent: 100,
        sensorStatus: 'online',
      })
      setRevision((v) => v + 1)
    } catch (err) {
      setError(getFriendlyAuthError(err))
    }
  }

  function downloadQr(bin: SmartBinRecord) {
    const dataUrl = qrPreviews[bin.id]
    if (!dataUrl) return
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = `${bin.bin_code}-qr.png`
    a.click()
  }

  return (
    <div className="grid gap-5">
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">QR GARBAGE BINS & IOT TELEMETRY</p>
            <h2 className="font-display text-ink mt-1 text-lg font-semibold">
              {editingId ? 'Edit Smart Bin' : 'Register Public Bin & Generate QR'}
            </h2>
          </div>
          <StatusBadge tone="info">IoT webhook: iot-bin-telemetry</StatusBadge>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <TextField
            label="Bin code"
            onChange={(e) => setBinCode(e.currentTarget.value)}
            placeholder="e.g. BIN-W01-01"
            value={binCode}
          />
          <SelectField
            label="Ward"
            onChange={(e) => setWardId(e.currentTarget.value)}
            options={[
              { label: 'Choose ward', value: '' },
              ...(wards ?? []).map((w) => ({
                label: `Ward ${w.ward_number} · ${w.ward_name}`,
                value: w.id,
              })),
            ]}
            value={wardId}
          />
          <TextField
            label="Location / Landmark"
            onChange={(e) => setLocationName(e.currentTarget.value)}
            placeholder="e.g. Main Market Junction"
            value={locationName}
          />
          <TextField
            label="Hardware device ID (optional)"
            onChange={(e) => setDeviceId(e.currentTarget.value)}
            placeholder="Gateway serial / MQTT client ID"
            value={deviceId}
          />
          <TextField
            label="Sensor model (optional)"
            onChange={(e) => setSensorModel(e.currentTarget.value)}
            placeholder="Ultrasonic HC-SR04"
            value={sensorModel}
          />
          <TextField
            label="Sensor protocol (optional)"
            onChange={(e) => setSensorProtocol(e.currentTarget.value)}
            placeholder="MQTT / HTTPS"
            value={sensorProtocol}
          />
          <SelectField
            label="Bin type"
            onChange={(e) =>
              setBinType(e.currentTarget.value as SmartBinRecord['bin_type'])
            }
            options={[
              { label: 'Mixed', value: 'mixed' },
              { label: 'Organic / Wet', value: 'organic' },
              { label: 'Recyclable', value: 'recyclable' },
              { label: 'Plastic', value: 'plastic' },
              { label: 'E-Waste', value: 'e_waste' },
              { label: 'Hazardous', value: 'hazardous' },
            ]}
            value={binType}
          />
          <TextField
            label="Capacity (liters)"
            onChange={(e) => setCapacityLiters(e.currentTarget.value)}
            type="number"
            value={capacityLiters}
          />
          <div className="flex items-end gap-2">
            <Button
              disabled={!binCode.trim() || !wardId || !locationName.trim()}
              loading={saving}
              onClick={() => void handleSaveBin()}
            >
              {editingId ? 'Save bin' : 'Add smart bin'}
            </Button>
            {editingId && (
              <Button onClick={resetForm} variant="ghost">
                Cancel
              </Button>
            )}
          </div>
        </div>

        <div>
          <p className="text-mist mb-2 text-xs font-medium">
            Click the map to set the bin&apos;s exact GPS coordinates
            {latitude !== null && longitude !== null
              ? ` (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`
              : ''}
          </p>
          <LocationPickerMap
            latitude={latitude}
            longitude={longitude}
            onPick={(lat, lng) => {
              setLatitude(lat)
              setLongitude(lng)
            }}
            wards={wards ?? []}
          />
        </div>

        <div className="border-line bg-abyss rounded-xl border p-3 text-xs">
          <p className="text-ink flex items-center gap-1.5 font-semibold">
            <Radio aria-hidden="true" className="text-neon" size={14} />
            IoT Sensor Integration Spec
          </p>
          <p className="text-muted mt-1 leading-5">
            Hardware gateways (ESP32 / ultrasonic fill sensors) can POST JSON{' '}
            <code>{`{ binCode, fillLevelPercent, batteryPercent, temperatureC, sensorStatus }`}</code>{' '}
            to the <code>iot-bin-telemetry</code> Edge Function with header{' '}
            <code>x-iot-device-key</code> matching your <code>IOT_INGEST_SECRET</code>{' '}
            Supabase secret. Include a registered <code>deviceId</code> when available.
            Bins with &ge;85% fill trigger automatic ward admin alerts. Until a gateway
            posts data, the dashboard displays no telemetry.
          </p>
        </div>

        {error && <ErrorState description={error} />}
      </Card>

      {loading ? (
        <Card>
          <p className="text-muted py-8 text-center text-sm">Loading smart bins…</p>
        </Card>
      ) : bins.length === 0 ? (
        <EmptyState
          description="Register a public bin above to generate its scannable QR reporting sticker and track telemetry."
          title="No smart bins registered"
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {bins.map((bin) => (
            <Card className="grid gap-4" key={bin.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Trash2 aria-hidden="true" className="text-neon" size={16} />
                    <h3 className="font-display text-ink text-base font-semibold">
                      {bin.bin_code}
                    </h3>
                    <StatusBadge
                      tone={
                        (bin.fill_level_percent ?? 0) >= 85
                          ? 'danger'
                          : bin.sensor_status === 'online'
                            ? 'success'
                            : 'neutral'
                      }
                    >
                      {bin.sensor_status}
                    </StatusBadge>
                  </div>
                  <p className="text-mist mt-1 text-xs">
                    {bin.location_name} · Ward {bin.ward_number ?? '—'} · {bin.bin_type}
                  </p>
                  <p className="text-muted mt-1 text-xs">
                    Fill:{' '}
                    {bin.fill_level_percent !== null
                      ? `${bin.fill_level_percent}%`
                      : 'No telemetry yet'}{' '}
                    {bin.last_telemetry_at
                      ? `(${new Date(bin.last_telemetry_at).toLocaleString()})`
                      : ''}
                  </p>
                  {bin.device_id && (
                    <p className="text-muted mt-1 text-xs">
                      Device: {bin.device_id} · {bin.sensor_model ?? 'Model unspecified'}{' '}
                      · {bin.sensor_protocol ?? 'Protocol unspecified'}
                    </p>
                  )}
                </div>
                {qrPreviews[bin.id] && (
                  <img
                    alt={`QR code for ${bin.bin_code}`}
                    className="border-line size-20 rounded-lg border bg-white p-1"
                    src={qrPreviews[bin.id]}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <TextField
                  label="Development-only test fill %"
                  max={100}
                  min={0}
                  onChange={(e) =>
                    setTelemetryFill((cur) => ({
                      ...cur,
                      [bin.id]: e.currentTarget.value,
                    }))
                  }
                  placeholder="0-100"
                  type="number"
                  value={telemetryFill[bin.id] ?? ''}
                />
                <Button
                  leadingIcon={<Activity aria-hidden="true" size={14} />}
                  onClick={() => void handleRecordTelemetry(bin)}
                  size="sm"
                  variant="secondary"
                >
                  Record development test reading
                </Button>
                <Button
                  leadingIcon={<Download aria-hidden="true" size={14} />}
                  onClick={() => downloadQr(bin)}
                  size="sm"
                  variant="secondary"
                >
                  QR PNG
                </Button>
                <Button
                  leadingIcon={<QrCode aria-hidden="true" size={14} />}
                  onClick={() => {
                    setEditingId(bin.id)
                    setBinCode(bin.bin_code)
                    setDeviceId(bin.device_id ?? '')
                    setSensorModel(bin.sensor_model ?? '')
                    setSensorProtocol(bin.sensor_protocol ?? '')
                    setWardId(bin.ward_id)
                    setLocationName(bin.location_name)
                    setLatitude(bin.latitude)
                    setLongitude(bin.longitude)
                    setBinType(bin.bin_type)
                    setCapacityLiters(String(bin.capacity_liters))
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Edit
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

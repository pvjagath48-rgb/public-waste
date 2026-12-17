import { LocateFixed, MapPin, Navigation, Power, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import {
  getWorkerSelfInfo,
  getWorkerTaskDetail,
  listWorkerSchedules,
  listWorkerTasks,
  startWorkerTask,
  submitWorkerCompletion,
  updateWorkerConsentLocation,
  type WorkerSelfInfo,
  type WorkerTaskDetail,
  type WorkerTaskRow,
  type WorkerScheduleRow,
} from '../../../services/complaintWorkflowService.ts'
import {
  getFriendlyAuthError,
  getFriendlyWorkflowError,
} from '../../../services/authErrors.ts'
import {
  listPublicSmartBins,
  listPublicWards,
  subscribeToAuthorizedTable,
} from '../../../services/citizenService.ts'
import type { SmartBinRecord, WardRecord } from '../../../types/waste.ts'
import {
  assessGpsAccuracy,
  formatDistance,
  getCurrentDevicePosition,
  getExternalNavigationUrls,
  getLocationPermissionState,
  haversineDistanceMeters,
  isSecureLocationOrigin,
  registerWorkerTrackingStopper,
  shouldPublishWorkerLocationUpdate,
  startConsentLocationWatch,
  subscribeLocationPermissionChanges,
  type DeviceGpsPosition,
  type GpsCoordinateSample,
  type GpsPermissionState,
} from '../../../services/gpsService.ts'
import { LocalImagePreviews } from '../../common/LocalImagePreviews.tsx'
import { EvidenceGallery } from '../shared/EvidenceGallery.tsx'
import { ComplaintLocationMap, type MapPoint } from '../../maps/LocationMaps.tsx'
import {
  WardInteractiveMapWorkspace,
  type InteractiveComplaintPin,
} from '../../maps/WardInteractiveMapWorkspace.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { DataTable, type DataTableColumn } from '../../ui/DataTable.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { Notification } from '../../ui/Notification.tsx'
import { PageHeader } from '../../ui/PageHeader.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import {
  formatComplaintStatus,
  formatDashboardDate,
  getComplaintStatusTone,
} from '../citizen/citizenUi.ts'
import { AssignmentHistory, StatusHistory } from '../workflow/WorkflowHistory.tsx'

const pageSize = 20
const taskStatusSchema = z.enum([
  'all',
  'assigned',
  'in_progress',
  'completed',
  'cancelled',
])
const quantitySchema = z.coerce.number().positive().max(1_000_000_000)

function formatTaskStatus(status: WorkerTaskRow['task_status']): string {
  return status.replaceAll('_', ' ')
}

interface TaskListState {
  key: string
  tasks: WorkerTaskRow[]
  total: number
  error: string | null
}

interface TaskDetailState {
  key: string
  detail: WorkerTaskDetail | null
  error: string | null
}

type WorkerTaskStatus = 'assigned' | 'in_progress' | 'completed'
type WorkerOverview = Record<WorkerTaskStatus, number>

function WorkerTaskDetailPanel({
  detail,
  userId,
  livePosition,
  onChanged,
}: {
  detail: WorkerTaskDetail
  userId: string
  livePosition: DeviceGpsPosition | null
  onChanged: () => void
}) {
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState<'kg' | 'tonne' | 'bag' | 'm3'>('kg')
  const [remarks, setRemarks] = useState('')
  const [beforeImage, setBeforeImage] = useState<File | null>(null)
  const [afterImage, setAfterImage] = useState<File | null>(null)
  const [fileInputRevision, setFileInputRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const { task } = detail

  const runAction = useCallback(
    async (action: () => Promise<void>, successMessage: string) => {
      setBusy(true)
      setError(null)
      setMessage(null)
      try {
        await action()
        setMessage(successMessage)
        onChanged()
      } catch (actionError) {
        setError(getFriendlyWorkflowError(actionError))
      } finally {
        setBusy(false)
      }
    },
    [onChanged],
  )

  const submitEvidence = () => {
    let parsedQuantity: number
    try {
      parsedQuantity = quantitySchema.parse(quantity)
      if (!afterImage) throw new Error('An after-collection photograph is required.')
    } catch (validationError) {
      setError(getFriendlyWorkflowError(validationError))
      return
    }

    void runAction(async () => {
      await submitWorkerCompletion(userId, {
        taskId: task.id,
        quantity: parsedQuantity,
        unit,
        remarks,
        beforeImage,
        afterImage,
      })
      setQuantity('')
      setRemarks('')
      setBeforeImage(null)
      setAfterImage(null)
      setFileInputRevision((value) => value + 1)
    }, 'Completion evidence submitted. The complaint is awaiting administrator verification.')
  }

  const mapPoints = useMemo<MapPoint[]>(() => {
    const pts: MapPoint[] = []
    if (detail.latitude !== null && detail.longitude !== null) {
      pts.push({
        id: task.id,
        latitude: detail.latitude,
        longitude: detail.longitude,
        title: `${task.complaint_number} · Target Site`,
        description: task.address ?? undefined,
        status: task.complaint_status,
        accuracyMeters: detail.locationAccuracyM,
        tone: 'admin',
      })
    }
    if (livePosition) {
      pts.push({
        id: 'worker-live',
        latitude: livePosition.latitude,
        longitude: livePosition.longitude,
        title: 'Your Live GPS Position',
        accuracyMeters: livePosition.accuracyMeters,
        updatedAt: livePosition.timestamp,
        tone: 'worker',
      })
    }
    return pts
  }, [
    detail.latitude,
    detail.locationAccuracyM,
    detail.longitude,
    livePosition,
    task.address,
    task.complaint_number,
    task.complaint_status,
    task.id,
  ])

  const distanceToSite =
    livePosition && detail.latitude !== null && detail.longitude !== null
      ? haversineDistanceMeters(
          livePosition.latitude,
          livePosition.longitude,
          detail.latitude,
          detail.longitude,
        )
      : null

  const navUrls =
    detail.latitude !== null && detail.longitude !== null
      ? getExternalNavigationUrls(
          detail.latitude,
          detail.longitude,
          livePosition?.latitude,
          livePosition?.longitude,
        )
      : null

  const routePolyline: Array<[number, number]> =
    livePosition && detail.latitude !== null && detail.longitude !== null
      ? [
          [livePosition.latitude, livePosition.longitude],
          [detail.latitude, detail.longitude],
        ]
      : []

  return (
    <div className="grid gap-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-neon text-xs font-semibold tracking-wide">
              {task.complaint_number}
            </p>
            <h2 className="font-display text-ink mt-2 text-2xl font-semibold tracking-tight">
              {task.complaint_title}
            </h2>
            <p className="text-muted mt-2 text-xs">
              Task reference: <span className="font-mono">{task.id}</span>
            </p>
          </div>
          <StatusBadge tone={getComplaintStatusTone(task.complaint_status)}>
            {formatComplaintStatus(task.complaint_status)}
          </StatusBadge>
        </div>
        <div className="border-line mt-5 grid gap-3 border-t pt-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <TaskFact label="Task status" value={formatTaskStatus(task.task_status)} />
          <TaskFact label="Category" value={task.category_name} />
          <TaskFact label="Priority" value={task.priority} />
          <TaskFact label="Ward" value={`${task.ward_number} · ${task.ward_name}`} />
          <TaskFact label="Location" value={task.address ?? 'Not provided'} />
          <TaskFact label="Assigned" value={formatDashboardDate(task.assigned_at)} />
          {task.started_at && (
            <TaskFact label="Started" value={formatDashboardDate(task.started_at)} />
          )}
          {task.due_at && (
            <TaskFact
              label="Target deadline"
              value={new Date(task.due_at).toLocaleString()}
            />
          )}
          {distanceToSite !== null && (
            <TaskFact
              label="Distance from your GPS"
              value={formatDistance(distanceToSite)}
            />
          )}
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-ink text-lg font-semibold">
              GPS Navigation & Collection Location
            </h3>
            <p className="text-mist mt-2 text-sm leading-6 whitespace-pre-wrap">
              {detail.description}
            </p>
          </div>
          {navUrls && (
            <div className="flex flex-wrap gap-2">
              <a
                className="border-neon/70 bg-neon text-void inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition hover:opacity-90"
                href={navUrls.googleMapsUrl}
                rel="noreferrer"
                target="_blank"
              >
                <Navigation aria-hidden="true" size={14} />
                Google Maps Directions
              </a>
              <a
                className="border-line-bright bg-panel-raised text-ink hover:border-neon/50 inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition"
                href={navUrls.openStreetMapUrl}
                rel="noreferrer"
                target="_blank"
              >
                <MapPin aria-hidden="true" size={14} />
                OpenStreetMap Route
              </a>
            </div>
          )}
        </div>

        {detail.latitude !== null && detail.longitude !== null && (
          <p className="text-muted mt-3 text-xs">
            Site Coordinates: {detail.latitude.toFixed(5)}, {detail.longitude.toFixed(5)}
            {detail.locationAccuracyM != null
              ? ` (±${Math.round(detail.locationAccuracyM)} m)`
              : ''}
          </p>
        )}
        {mapPoints.length > 0 && (
          <div className="mt-4">
            <ComplaintLocationMap points={mapPoints} routePolyline={routePolyline} />
          </div>
        )}
      </Card>

      {task.task_status === 'assigned' && (
        <Card>
          <h3 className="font-display text-ink text-lg font-semibold">
            Accept and start this task
          </h3>
          <p className="text-muted mt-2 text-sm leading-6">
            Starting records the task start time and notifies the citizen.
          </p>
          <Button
            className="mt-4"
            loading={busy}
            onClick={() =>
              void runAction(
                () => startWorkerTask(task.id),
                'Task started. The citizen has been notified.',
              )
            }
          >
            Accept & start collection
          </Button>
        </Card>
      )}

      {task.task_status === 'in_progress' && (
        <Card>
          <h3 className="font-display text-ink text-lg font-semibold">
            Submit collection evidence
          </h3>
          <p className="text-muted mt-2 text-sm leading-6">
            Upload an after-collection image and optional before-collection photograph.
            Both images are stored privately in Supabase.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField
              label="Collected quantity"
              min="0.001"
              onChange={(event) => setQuantity(event.currentTarget.value)}
              required
              step="0.001"
              type="number"
              value={quantity}
            />
            <SelectField
              label="Quantity unit"
              onChange={(event) =>
                setUnit(
                  z.enum(['kg', 'tonne', 'bag', 'm3']).parse(event.currentTarget.value),
                )
              }
              options={[
                { label: 'Kilograms (kg)', value: 'kg' },
                { label: 'Tonnes', value: 'tonne' },
                { label: 'Bags', value: 'bag' },
                { label: 'Cubic metres (m³)', value: 'm3' },
              ]}
              value={unit}
            />
            <label className="grid gap-2">
              <span className="text-mist text-sm font-medium">
                Before collection photo (recommended)
              </span>
              <input
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="bg-abyss border-line text-mist min-h-11 w-full rounded-xl border px-3 py-2 text-sm"
                key={`before-${fileInputRevision}`}
                onChange={(event) =>
                  setBeforeImage(event.currentTarget.files?.[0] ?? null)
                }
                type="file"
              />
              <span className="text-muted text-xs">Maximum file size: 10 MiB.</span>
              {beforeImage && (
                <LocalImagePreviews
                  files={[beforeImage]}
                  label="Before collection preview"
                />
              )}
            </label>
            <label className="grid gap-2">
              <span className="text-mist text-sm font-medium">
                After image (required)
              </span>
              <input
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="bg-abyss border-line text-mist min-h-11 w-full rounded-xl border px-3 py-2 text-sm"
                key={`after-${fileInputRevision}`}
                onChange={(event) =>
                  setAfterImage(event.currentTarget.files?.[0] ?? null)
                }
                required
                type="file"
              />
              <span className="text-muted text-xs">Maximum file size: 10 MiB.</span>
              {afterImage && (
                <LocalImagePreviews
                  files={[afterImage]}
                  label="After collection preview"
                />
              )}
            </label>
            <label className="grid gap-2 sm:col-span-2">
              <span className="text-mist text-sm font-medium">Collection remarks</span>
              <textarea
                className="bg-abyss border-line focus:border-neon/60 text-ink min-h-24 rounded-xl border px-3.5 py-3 text-sm outline-none"
                maxLength={2000}
                onChange={(event) => setRemarks(event.currentTarget.value)}
                value={remarks}
              />
            </label>
          </div>
          <Button
            className="mt-5"
            disabled={!quantity || !afterImage}
            loading={busy}
            onClick={submitEvidence}
          >
            Complete task and submit evidence
          </Button>
        </Card>
      )}

      {task.task_status === 'completed' && (
        <Card>
          <h3 className="font-display text-ink text-lg font-semibold">
            {task.complaint_status === 'resolved'
              ? 'Task verified and complaint resolved'
              : 'Submitted for administrator verification'}
          </h3>
          <p className="text-muted mt-2 text-sm leading-6">
            {task.complaint_status === 'resolved'
              ? 'The administrator verified the collection evidence.'
              : 'The task is complete. The complaint remains in progress until an administrator verifies the evidence.'}
          </p>
        </Card>
      )}

      {task.task_status === 'cancelled' && (
        <Card>
          <h3 className="font-display text-ink text-lg font-semibold">
            Assignment cancelled
          </h3>
          <p className="text-muted mt-2 text-sm">
            This task is no longer active. Check with an administrator for reassignment.
          </p>
        </Card>
      )}

      {detail.images.length > 0 && (
        <EvidenceGallery images={detail.images} title="Citizen report photographs" />
      )}
      {detail.collectionEvidence.length > 0 && (
        <Card>
          <h3 className="font-display text-ink text-lg font-semibold">
            Submitted collection evidence
          </h3>
          <div className="mt-4 grid gap-4">
            {detail.collectionEvidence.map((record) => (
              <div className="border-line bg-abyss rounded-xl border p-4" key={record.id}>
                <p className="text-ink text-sm font-semibold">
                  {record.waste_quantity} {record.quantity_unit}
                </p>
                {record.collection_remarks && (
                  <p className="text-mist mt-2 text-sm">{record.collection_remarks}</p>
                )}
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <EvidencePreview label="Before" url={record.before_url} />
                  <EvidencePreview label="After" url={record.after_url} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
      {detail.evidenceWarnings > 0 && (
        <p className="text-warning text-sm" role="status">
          {detail.evidenceWarnings} private evidence file(s) could not be opened.
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <StatusHistory events={detail.statusHistory} />
        <AssignmentHistory events={detail.assignmentHistory} />
      </div>
      {error && <ErrorState description={error} />}
      {message && (
        <p className="text-neon text-sm" role="status">
          {message}
        </p>
      )}
    </div>
  )
}

function TaskFact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-muted text-[0.65rem] font-semibold tracking-wide uppercase">
        {label}
      </p>
      <p className="text-mist mt-1 text-sm break-words">{value}</p>
    </div>
  )
}

function EvidencePreview({ label, url }: { label: string; url: string | null }) {
  return url ? (
    <a
      className="border-line block overflow-hidden rounded-xl border"
      href={url}
      rel="noreferrer"
      target="_blank"
    >
      <img
        alt={`${label} collection evidence`}
        className="h-36 w-full object-cover"
        src={url}
      />
    </a>
  ) : (
    <div className="border-line text-muted flex min-h-28 items-center justify-center rounded-xl border text-xs">
      {label} image unavailable
    </div>
  )
}

export function WorkerTaskManagement({ userId }: { userId: string }) {
  const [searchParams] = useSearchParams()
  const initialView = searchParams.get('view')
  const [workerSection, setWorkerSection] = useState<
    'home' | 'tasks' | 'schedule' | 'map' | 'records' | 'history'
  >(
    initialView === 'schedule' ||
      initialView === 'map' ||
      initialView === 'records' ||
      initialView === 'history'
      ? initialView
      : 'home',
  )
  const [status, setStatus] = useState<
    'all' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'
  >('all')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [listState, setListState] = useState<TaskListState | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailRevision, setDetailRevision] = useState(0)
  const [detailState, setDetailState] = useState<TaskDetailState | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [overview, setOverview] = useState<WorkerOverview | null>(null)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [todaySchedule, setTodaySchedule] = useState<WorkerScheduleRow[]>([])
  const [scheduleError, setScheduleError] = useState<string | null>(null)

  const [selfInfo, setSelfInfo] = useState<WorkerSelfInfo | null>(null)
  const [permissionState, setPermissionState] = useState<GpsPermissionState>('prompt')
  const [sharingConsent, setSharingConsent] = useState(false)
  const [livePosition, setLivePosition] = useState<DeviceGpsPosition | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list')
  const [wards, setWards] = useState<WardRecord[]>([])
  const [smartBins, setSmartBins] = useState<SmartBinRecord[]>([])
  const [selectedMapWardId, setSelectedMapWardId] = useState('')
  const [mapStatusFilter, setMapStatusFilter] = useState('all')
  const lastPublishedSampleRef = useRef<GpsCoordinateSample | null>(null)
  const uploadInFlightRef = useRef(false)
  const secureLocationOrigin = isSecureLocationOrigin()
  const today = new Date().toISOString().slice(0, 10)

  const queryKey = JSON.stringify([userId, status, page, revision])

  useEffect(() => {
    void getLocationPermissionState().then(setPermissionState)
    return subscribeLocationPermissionChanges(setPermissionState)
  }, [])

  useEffect(() => {
    let active = true
    void Promise.all([
      getWorkerSelfInfo(userId),
      listPublicWards().catch(() => []),
      listPublicSmartBins().catch(() => []),
    ])
      .then(([info, wardRows, binRows]) => {
        if (!active) return
        setSelfInfo(info)
        setWards(wardRows)
        setSmartBins(binRows)
        if (info.wardId) {
          setSelectedMapWardId((cur) => cur || info.wardId!)
        }
        if (info.lastUpdatedAt) setLastSyncedAt(info.lastUpdatedAt)
        if (info.isSharingEnabled) {
          setSharingConsent(true)
          if (info.latitude !== null && info.longitude !== null) {
            const hydratedPos: DeviceGpsPosition = {
              latitude: info.latitude,
              longitude: info.longitude,
              accuracyMeters: info.accuracyMeters ?? 0,
              heading: null,
              speedMps: null,
              timestamp: info.lastUpdatedAt ?? new Date().toISOString(),
              timestampMs: info.lastUpdatedAt
                ? Date.parse(info.lastUpdatedAt)
                : Date.now(),
            }
            setLivePosition((cur) => cur ?? hydratedPos)
            lastPublishedSampleRef.current = {
              latitude: hydratedPos.latitude,
              longitude: hydratedPos.longitude,
              accuracyMeters: hydratedPos.accuracyMeters,
              timestampMs: hydratedPos.timestampMs,
            }
          }
        }
      })
      .catch(() => {
        // Handled cleanly in task list error state if unprovisioned
      })
    return () => {
      active = false
    }
  }, [userId, revision])

  // Consent-gated live location watch using navigator.geolocation.watchPosition()
  useEffect(() => {
    if (!sharingConsent) return

    let active = true
    const stopWatch = startConsentLocationWatch(
      (position) => {
        if (!active) return
        setLivePosition(position)
        setGpsError(null)
        setPermissionState('granted')

        const nextSample: GpsCoordinateSample = {
          latitude: position.latitude,
          longitude: position.longitude,
          accuracyMeters: position.accuracyMeters,
          timestampMs: position.timestampMs,
        }
        const decision = shouldPublishWorkerLocationUpdate(
          lastPublishedSampleRef.current,
          nextSample,
        )

        if (decision.shouldPublish && !uploadInFlightRef.current) {
          uploadInFlightRef.current = true
          lastPublishedSampleRef.current = nextSample
          void updateWorkerConsentLocation({
            sharingEnabled: true,
            latitude: position.latitude,
            longitude: position.longitude,
            accuracyMeters: position.accuracyMeters,
            heading: position.heading,
            speedMps: position.speedMps,
          })
            .then(() => {
              if (active) setLastSyncedAt(position.timestamp)
            })
            .catch((err: unknown) => {
              if (active) setGpsError(getFriendlyAuthError(err))
            })
            .finally(() => {
              uploadInFlightRef.current = false
            })
        }
      },
      (err) => {
        if (active) setGpsError(err.message)
      },
    )

    const unregisterLogoutStopper = registerWorkerTrackingStopper(async () => {
      active = false
      stopWatch()
      await updateWorkerConsentLocation({ sharingEnabled: false }).catch(() => null)
    })

    const handlePageHide = () => {
      stopWatch()
    }
    window.addEventListener('pagehide', handlePageHide)

    return () => {
      active = false
      stopWatch()
      unregisterLogoutStopper()
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [sharingConsent])

  async function toggleLocationSharing() {
    setGpsError(null)
    if (sharingConsent) {
      setSharingConsent(false)
      lastPublishedSampleRef.current = null
      try {
        await updateWorkerConsentLocation({ sharingEnabled: false })
        setLivePosition(null)
        setToastMessage('Live GPS location sharing disabled.')
      } catch (err) {
        setGpsError(getFriendlyAuthError(err))
      }
      return
    }

    try {
      const initial = await getCurrentDevicePosition()
      setLivePosition(initial)
      setPermissionState('granted')
      lastPublishedSampleRef.current = {
        latitude: initial.latitude,
        longitude: initial.longitude,
        accuracyMeters: initial.accuracyMeters,
        timestampMs: initial.timestampMs,
      }
      await updateWorkerConsentLocation({
        sharingEnabled: true,
        latitude: initial.latitude,
        longitude: initial.longitude,
        accuracyMeters: initial.accuracyMeters,
        heading: initial.heading,
        speedMps: initial.speedMps,
      })
      setLastSyncedAt(initial.timestamp)
      setSharingConsent(true)
      setToastMessage('Live GPS location sharing enabled with your consent.')
    } catch (err) {
      setPermissionState(await getLocationPermissionState())
      setGpsError(err instanceof Error ? err.message : getFriendlyAuthError(err))
    }
  }

  useEffect(() => {
    let active = true
    const statuses: WorkerTaskStatus[] = ['assigned', 'in_progress', 'completed']
    void Promise.all(
      statuses.map((taskStatus) => listWorkerTasks(userId, taskStatus, 0, 1)),
    )
      .then((results) => {
        if (!active) return
        setOverview({
          assigned: results[0]?.total ?? 0,
          in_progress: results[1]?.total ?? 0,
          completed: results[2]?.total ?? 0,
        })
        setOverviewError(null)
      })
      .catch((error: unknown) => {
        if (active) setOverviewError(getFriendlyAuthError(error))
      })
    return () => {
      active = false
    }
  }, [revision, userId])

  useEffect(() => {
    let active = true
    void listWorkerSchedules(userId, today)
      .then((schedules) => {
        if (active) {
          setTodaySchedule(schedules)
          setScheduleError(null)
        }
      })
      .catch((error: unknown) => {
        if (active) setScheduleError(getFriendlyAuthError(error))
      })
    return () => {
      active = false
    }
  }, [revision, today, userId])

  useEffect(
    () =>
      subscribeToAuthorizedTable(`worker-tasks:${userId}`, 'collection_tasks', () =>
        setRevision((value) => value + 1),
      ),
    [userId],
  )

  useEffect(() => {
    let active = true
    void listWorkerTasks(userId, status, page * pageSize, pageSize)
      .then((result) => {
        if (active) {
          setListState({
            key: queryKey,
            tasks: result.tasks,
            total: result.total,
            error: null,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setListState({
            key: queryKey,
            tasks: [],
            total: 0,
            error: getFriendlyAuthError(error),
          })
        }
      })
    return () => {
      active = false
    }
  }, [page, queryKey, revision, status, userId])

  useEffect(() => {
    if (!selectedId) return
    let active = true
    const key = `${selectedId}:${detailRevision}`
    void getWorkerTaskDetail(userId, selectedId)
      .then((detail) => {
        if (active) setDetailState({ key, detail, error: null })
      })
      .catch((error: unknown) => {
        if (active)
          setDetailState({ key, detail: null, error: getFriendlyAuthError(error) })
      })
    return () => {
      active = false
    }
  }, [detailRevision, selectedId, userId])

  const refreshAfterAction = useCallback(() => {
    setRevision((value) => value + 1)
    setDetailRevision((value) => value + 1)
    setToastMessage('The task update was saved.')
  }, [])

  const columns = useMemo<DataTableColumn<WorkerTaskRow>[]>(
    () => [
      {
        key: 'complaint',
        header: 'Complaint',
        cell: (task) => (
          <button
            className="text-left"
            onClick={() => setSelectedId(task.id)}
            type="button"
          >
            <span className="text-neon block text-xs font-semibold">
              {task.complaint_number}
            </span>
            <span className="text-ink mt-1 block max-w-56 truncate font-medium">
              {task.complaint_title}
            </span>
          </button>
        ),
      },
      { key: 'category', header: 'Category', cell: (task) => task.category_name },
      { key: 'priority', header: 'Priority', cell: (task) => task.priority },
      {
        key: 'ward',
        header: 'Ward',
        cell: (task) => `${task.ward_number} · ${task.ward_name}`,
      },
      {
        key: 'assigned',
        header: 'Assigned',
        cell: (task) => formatDashboardDate(task.assigned_at),
      },
      {
        key: 'status',
        header: 'Task status',
        cell: (task) => (
          <StatusBadge
            tone={
              task.task_status === 'completed'
                ? 'success'
                : task.task_status === 'cancelled'
                  ? 'danger'
                  : task.task_status === 'in_progress'
                    ? 'info'
                    : 'warning'
            }
          >
            {formatTaskStatus(task.task_status)}
          </StatusBadge>
        ),
      },
    ],
    [],
  )

  const currentList = listState?.key === queryKey ? listState : null
  const detailKey = selectedId ? `${selectedId}:${detailRevision}` : null
  const currentDetail = detailState?.key === detailKey ? detailState : null

  return (
    <div className="grid gap-7">
      <PageHeader
        description="View your assigned ward, share live GPS location with explicit consent, navigate to sites, and submit before/after collection proof."
        eyebrow={
          selfInfo
            ? `FIELD WORKER · ${selfInfo.employeeNumber}${selfInfo.wardNumber ? ` · WARD ${selfInfo.wardNumber} (${selfInfo.wardName})` : ''}`
            : 'FIELD TEAM'
        }
        title="My collection tasks"
      />

      <nav
        aria-label="Worker dashboard pages"
        className="border-line bg-panel flex gap-1.5 overflow-x-auto rounded-2xl border p-2"
      >
        {(
          [
            ['home', 'Worker Home'],
            ['tasks', 'My Tasks'],
            ['schedule', "Today's Schedule"],
            ['map', 'GPS Map'],
            ['records', 'Collection Records'],
            ['history', 'Task History'],
          ] as const
        ).map(([value, label]) => (
          <button
            className={`shrink-0 rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${workerSection === value ? 'bg-neon text-void' : 'text-mist hover:bg-panel-soft hover:text-ink'}`}
            key={value}
            onClick={() => {
              setWorkerSection(value)
              if (value === 'map') setViewMode('map')
              if (value === 'tasks' || value === 'home') setViewMode('list')
              if (value === 'records' || value === 'history') {
                setStatus('completed')
                setPage(0)
              }
            }}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>

      {workerSection === 'schedule' && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">FIELD PLAN · {today}</p>
              <h2 className="font-display text-ink mt-1 text-lg font-semibold">
                Today&apos;s collection schedule
              </h2>
            </div>
            <StatusBadge tone="info">{todaySchedule.length} stops</StatusBadge>
          </div>
          {scheduleError ? (
            <p className="text-danger mt-4 text-sm">{scheduleError}</p>
          ) : todaySchedule.length ? (
            <div className="mt-4 grid gap-3">
              {todaySchedule.map((schedule) => (
                <div
                  className="border-line bg-abyss flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4"
                  key={schedule.id}
                >
                  <div>
                    <p className="text-neon text-sm font-semibold">
                      {schedule.scheduledTime}
                    </p>
                    <p className="text-ink mt-1 text-sm font-medium">
                      {schedule.categoryName} · Ward {schedule.wardNumber} ·{' '}
                      {schedule.wardName}
                    </p>
                    {schedule.collectionArea && (
                      <p className="text-muted mt-1 text-xs">
                        Area: {schedule.collectionArea}
                      </p>
                    )}
                    {schedule.taskDeadline && (
                      <p className="text-muted mt-1 text-xs">
                        Deadline: {new Date(schedule.taskDeadline).toLocaleString()}
                      </p>
                    )}
                    {schedule.latitude !== null && schedule.longitude !== null && (
                      <a
                        className="text-neon mt-2 inline-block text-xs font-semibold"
                        href={`https://www.google.com/maps/dir/?api=1&destination=${schedule.latitude},${schedule.longitude}`}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Navigate to collection area
                      </a>
                    )}
                    {schedule.routeNotes && (
                      <p className="text-muted mt-1 text-xs">{schedule.routeNotes}</p>
                    )}
                  </div>
                  <div className="text-right text-xs">
                    <StatusBadge
                      tone={
                        schedule.status === 'completed'
                          ? 'success'
                          : schedule.status === 'cancelled'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {schedule.status}
                    </StatusBadge>
                    {schedule.vehicleNumber && (
                      <p className="text-muted mt-2">Vehicle {schedule.vehicleNumber}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-muted mt-4 text-sm">
              No collection schedule has been assigned for today.
            </p>
          )}
        </Card>
      )}

      <Card className="border-neon/25 grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck aria-hidden="true" className="text-neon" size={18} />
              <h2 className="font-display text-ink text-lg font-semibold">
                Live GPS Location Sharing (Consent-Gated)
              </h2>
              <StatusBadge dot tone={sharingConsent ? 'success' : 'neutral'}>
                {sharingConsent ? 'Sharing live GPS' : 'Sharing off'}
              </StatusBadge>
              <StatusBadge
                tone={
                  permissionState === 'granted'
                    ? 'success'
                    : permissionState === 'denied' || permissionState === 'unsupported'
                      ? 'danger'
                      : 'neutral'
                }
              >
                Permission: {permissionState}
              </StatusBadge>
            </div>
            <p className="text-muted mt-1.5 text-xs leading-5">
              Only authorized ward and municipal administrators can view your live GPS
              while sharing is enabled. Tracking stops on logout or when disabled, and
              redundant updates are automatically throttled (&ge; 5 m move or 30 s
              heartbeat).
            </p>
          </div>
          <Button
            disabled={!sharingConsent && permissionState === 'unsupported'}
            leadingIcon={
              sharingConsent ? (
                <Power aria-hidden="true" size={16} />
              ) : (
                <LocateFixed aria-hidden="true" size={16} />
              )
            }
            onClick={() => void toggleLocationSharing()}
            type="button"
            variant={sharingConsent ? 'danger' : 'primary'}
          >
            {sharingConsent ? 'Disable Location Sharing' : 'Enable Location Sharing'}
          </Button>
        </div>

        {!secureLocationOrigin && (
          <p
            className="border-warning/35 bg-warning/10 text-warning rounded-xl border px-3.5 py-2.5 text-xs"
            role="alert"
          >
            Mobile live GPS tracking requires HTTPS in production. Open this portal over
            HTTPS on Android devices.
          </p>
        )}

        <div className="border-line bg-abyss grid gap-3 rounded-xl border p-3.5 text-xs sm:grid-cols-4">
          <div>
            <span className="text-muted block">Assigned Ward</span>
            <span className="text-ink font-semibold">
              {selfInfo?.wardNumber
                ? `Ward ${selfInfo.wardNumber} · ${selfInfo.wardName}`
                : 'Unassigned'}
            </span>
          </div>
          <div>
            <span className="text-muted block">GPS Coordinates</span>
            <span className="text-ink font-mono font-semibold">
              {livePosition
                ? `${livePosition.latitude.toFixed(6)}, ${livePosition.longitude.toFixed(6)}`
                : 'Not sharing'}
            </span>
          </div>
          <div>
            <span className="text-muted block">GPS Accuracy</span>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <span className="text-ink font-semibold">
                {livePosition ? `±${livePosition.accuracyMeters} m` : '—'}
              </span>
              {livePosition && (
                <StatusBadge tone={assessGpsAccuracy(livePosition.accuracyMeters).tone}>
                  {assessGpsAccuracy(livePosition.accuracyMeters).label}
                </StatusBadge>
              )}
            </div>
          </div>
          <div>
            <span className="text-muted block">Last Updated</span>
            <span className="text-ink font-semibold">
              {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
            </span>
          </div>
        </div>

        {gpsError && (
          <p className="text-danger text-xs" role="alert">
            {gpsError}
          </p>
        )}
      </Card>

      {overviewError && <ErrorState description={overviewError} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <OverviewCard
          label="Pending tasks"
          onClick={() => {
            setStatus('assigned')
            setPage(0)
          }}
          value={overview?.assigned}
        />
        <OverviewCard
          label="In progress"
          onClick={() => {
            setStatus('in_progress')
            setPage(0)
          }}
          value={overview?.in_progress}
        />
        <OverviewCard
          label="Completed (history)"
          onClick={() => {
            setStatus('completed')
            setPage(0)
          }}
          value={overview?.completed}
        />
      </div>

      <Card className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-[14rem] flex-1">
          <SelectField
            label="Task status filter"
            onChange={(event) => {
              setStatus(taskStatusSchema.parse(event.currentTarget.value))
              setPage(0)
            }}
            options={[
              { label: 'All tasks', value: 'all' },
              { label: 'Assigned', value: 'assigned' },
              { label: 'In progress', value: 'in_progress' },
              { label: 'Completed', value: 'completed' },
              { label: 'Cancelled', value: 'cancelled' },
            ]}
            value={status}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => setViewMode('list')}
            size="sm"
            type="button"
            variant={viewMode === 'list' ? 'primary' : 'secondary'}
          >
            Task List
          </Button>
          <Button
            leadingIcon={<MapPin aria-hidden="true" size={15} />}
            onClick={() => setViewMode('map')}
            size="sm"
            type="button"
            variant={viewMode === 'map' ? 'primary' : 'secondary'}
          >
            Assigned Ward Map
          </Button>
        </div>
      </Card>

      {viewMode === 'map' && (
        <WardInteractiveMapWorkspace
          complaints={(currentList?.tasks ?? []).map((task): InteractiveComplaintPin => ({
            id: task.id,
            complaintNumber: task.complaint_number,
            title: task.complaint_title,
            wardId: task.ward_id,
            wardLabel: `Ward ${task.ward_number} · ${task.ward_name}`,
            address: task.address,
            status: task.complaint_status,
            latitude: task.latitude,
            longitude: task.longitude,
            accuracyMeters: task.location_accuracy_m,
            createdAt: task.created_at,
            actionLabel: 'Open task details',
            onAction: () => setSelectedId(task.id),
          }))}
          loading={!currentList}
          onRefresh={() => setRevision((v) => v + 1)}
          onSelectedWardIdChange={setSelectedMapWardId}
          onStatusFilterChange={setMapStatusFilter}
          roleMode="worker"
          selectedWardId={selectedMapWardId}
          smartBins={smartBins}
          statusFilter={mapStatusFilter}
          subtitle="Assigned complaint pins, ward boundaries, live worker GPS with accuracy circle, and nearby waste collection points."
          title="Worker Assigned Ward & Collection Map"
          wards={selfInfo?.wardId ? wards.filter((w) => w.id === selfInfo.wardId) : wards}
          workerSelfLocation={livePosition}
        />
      )}

      {!currentList ? (
        <Card aria-busy="true">
          <p className="text-mist py-10 text-center text-sm" role="status">
            Loading assigned tasks…
          </p>
        </Card>
      ) : currentList.error ? (
        <ErrorState
          description={currentList.error}
          onRetry={() => setRevision((v) => v + 1)}
        />
      ) : currentList.tasks.length ? (
        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
            <p className="text-mist text-sm">
              Showing {currentList.tasks.length} of {currentList.total} tasks
            </p>
            <div className="flex gap-2">
              <Button
                disabled={page === 0}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
                size="sm"
                variant="secondary"
              >
                Previous
              </Button>
              <Button
                disabled={(page + 1) * pageSize >= currentList.total}
                onClick={() => setPage((value) => value + 1)}
                size="sm"
                variant="secondary"
              >
                Next
              </Button>
            </div>
          </div>
          <DataTable
            caption="Collection tasks assigned to you"
            columns={columns}
            getRowKey={(task) => task.id}
            rows={currentList.tasks}
          />
        </Card>
      ) : (
        <EmptyState
          description={
            status === 'all'
              ? 'An administrator will assign eligible collection work to your account.'
              : `No ${status.replaceAll('_', ' ')} tasks are available.`
          }
          title={status === 'all' ? 'No tasks assigned' : 'No matching tasks'}
        />
      )}

      {selectedId && (
        <section aria-label="Selected collection task" aria-live="polite">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-ink text-xl font-semibold">
              Task details & navigation
            </h2>
            <Button onClick={() => setSelectedId(null)} variant="ghost">
              Close details
            </Button>
          </div>
          {!currentDetail ? (
            <Card aria-busy="true">
              <p className="text-muted text-sm" role="status">
                Loading task details…
              </p>
            </Card>
          ) : currentDetail.error ? (
            <ErrorState
              description={currentDetail.error}
              onRetry={() => setDetailRevision((value) => value + 1)}
            />
          ) : !currentDetail.detail ? (
            <EmptyState
              description="This task is not assigned to your worker account."
              title="Task unavailable"
            />
          ) : (
            <WorkerTaskDetailPanel
              detail={currentDetail.detail}
              key={currentDetail.detail.task.id}
              livePosition={livePosition}
              onChanged={refreshAfterAction}
              userId={userId}
            />
          )}
        </section>
      )}

      <Notification
        message={toastMessage ?? ''}
        onDismiss={() => setToastMessage(null)}
        open={toastMessage !== null}
        title="Worker workspace updated"
      />
    </div>
  )
}

function OverviewCard({
  label,
  value,
  onClick,
}: {
  label: string
  value: number | undefined
  onClick: () => void
}) {
  return (
    <button
      className="glass-panel rounded-card group hover:border-neon/35 p-4 text-left transition hover:-translate-y-0.5"
      onClick={onClick}
      type="button"
    >
      <span className="text-muted text-[0.65rem] font-semibold tracking-[0.14em] uppercase">
        {label}
      </span>
      <span className="font-display text-neon mt-2 block text-3xl font-semibold">
        {value === undefined ? '—' : value}
      </span>
    </button>
  )
}

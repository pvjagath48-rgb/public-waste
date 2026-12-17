import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, ImageOff, Lock, MapPin, RotateCcw } from 'lucide-react'
import { format } from 'date-fns'
import {
  getCitizenComplaintDetail,
  reopenCitizenComplaint,
  type ComplaintDetail,
} from '../../../services/citizenService.ts'
import {
  getFriendlyAuthError,
  getFriendlyWorkflowError,
} from '../../../services/authErrors.ts'
import { buildComplaintTrackingSteps } from '../../../utils/complaintReportingRules.ts'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { ComplaintLocationMap } from '../../maps/LocationMaps.tsx'
import { LoadingState } from '../../ui/Spinner.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import {
  formatComplaintStatus,
  formatDashboardDate,
  getComplaintStatusTone,
} from './citizenUi.ts'

interface CitizenComplaintDetailsProps {
  userId: string
  complaintId: string
  onBack: () => void
  onGiveFeedback: () => void
}

interface DetailLoadState {
  key: string
  detail: ComplaintDetail | null
  error: string | null
}

function getCitizenMilestones(detail: ComplaintDetail) {
  const statusTimes = new Map(
    detail.timeline.map((event) => [event.new_status, event.changed_at]),
  )
  const timestamps = [
    detail.complaint.created_at,
    statusTimes.get('verified') ?? statusTimes.get('under_review') ?? null,
    statusTimes.get('assigned') ?? null,
    statusTimes.get('in_progress') ?? null,
    detail.collectionRecords.find((record) => record.completed_at)?.completed_at ?? null,
    detail.complaint.resolved_at ?? statusTimes.get('resolved') ?? null,
  ]
  const labels = [
    'Complaint submitted',
    'Complaint verified',
    'Worker assigned',
    'Collection started',
    'Collection completed',
    'Resolution verified',
  ]
  const firstMissing = timestamps.findIndex((timestamp) => timestamp === null)
  return labels.map((label, index) => ({
    label,
    timestamp: timestamps[index],
    state:
      timestamps[index] !== null
        ? 'completed'
        : index === (firstMissing < 0 ? labels.length : firstMissing)
          ? 'current'
          : 'upcoming',
  }))
}

export function CitizenComplaintDetails({
  userId,
  complaintId,
  onBack,
  onGiveFeedback,
}: CitizenComplaintDetailsProps) {
  const [revision, setRevision] = useState(0)
  const [loadState, setLoadState] = useState<DetailLoadState | null>(null)
  const requestKey = `${userId}:${complaintId}:${revision}`

  useEffect(() => {
    let active = true
    void getCitizenComplaintDetail(userId, complaintId)
      .then((detail) => {
        if (active) setLoadState({ key: requestKey, detail, error: null })
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadState({
            key: requestKey,
            detail: null,
            error: getFriendlyAuthError(error),
          })
        }
      })
    return () => {
      active = false
    }
  }, [complaintId, requestKey, userId])

  const current = loadState?.key === requestKey ? loadState : null
  if (!current) return <LoadingState label="Loading complaint details" />
  if (current.error) {
    return (
      <ErrorState
        description={current.error}
        onRetry={() => setRevision((value) => value + 1)}
      />
    )
  }
  if (!current.detail) {
    return (
      <div className="grid gap-4">
        <Button
          className="w-fit"
          leadingIcon={<ArrowLeft size={15} />}
          onClick={onBack}
          variant="ghost"
        >
          Back to my complaints
        </Button>
        <EmptyState
          description="This complaint is unavailable or you do not have permission to view it."
          title="Complaint not found"
        />
      </div>
    )
  }

  return (
    <ComplaintDetailContent
      detail={current.detail}
      onBack={onBack}
      onGiveFeedback={onGiveFeedback}
      onReload={() => setRevision((value) => value + 1)}
    />
  )
}

function ComplaintDetailContent({
  detail,
  onBack,
  onGiveFeedback,
  onReload,
}: {
  detail: ComplaintDetail
  onBack: () => void
  onGiveFeedback: () => void
  onReload: () => void
}) {
  const { complaint } = detail
  const [reopenReason, setReopenReason] = useState('')
  const [reopenBusy, setReopenBusy] = useState(false)
  const [reopenError, setReopenError] = useState<string | null>(null)
  const [reopenMessage, setReopenMessage] = useState<string | null>(null)

  async function handleReopen() {
    setReopenError(null)
    setReopenMessage(null)
    setReopenBusy(true)
    try {
      await reopenCitizenComplaint(complaint.id, reopenReason)
      setReopenReason('')
      setReopenMessage('Complaint reopened and ward team notified.')
      onReload()
    } catch (err) {
      setReopenError(getFriendlyWorkflowError(err))
    } finally {
      setReopenBusy(false)
    }
  }
  return (
    <div className="grid gap-5">
      <Button
        className="w-fit"
        leadingIcon={<ArrowLeft aria-hidden="true" size={15} />}
        onClick={onBack}
        variant="ghost"
      >
        Back to my complaints
      </Button>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-neon text-xs font-semibold tracking-wide">
              {complaint.complaint_number}
            </p>
            <h2 className="font-display text-ink mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              {complaint.title}
            </h2>
            <p className="text-muted mt-2 text-xs">
              Complaint reference: <span className="font-mono">{complaint.id}</span>
            </p>
          </div>
          <StatusBadge tone={getComplaintStatusTone(complaint.status)}>
            {formatComplaintStatus(complaint.status)}
          </StatusBadge>
        </div>
        <div className="border-line mt-5 grid gap-3 border-t pt-5 text-sm sm:grid-cols-3">
          <DetailFact label="Category" value={detail.categoryName} />
          <DetailFact
            label="Ward"
            value={`${detail.wardNumber ? `${detail.wardNumber} · ` : ''}${detail.wardName}`}
          />
          <DetailFact
            label="Submitted"
            value={formatDashboardDate(complaint.created_at)}
          />
          <DetailFact
            label="Observed / Incident"
            value={format(new Date(complaint.incident_at), 'MMM d, yyyy · h:mm a')}
          />
          {complaint.due_at && (
            <DetailFact
              label="Target deadline"
              value={format(new Date(complaint.due_at), 'MMM d, yyyy · h:mm a')}
            />
          )}
          <DetailFact label="Priority" value={complaint.priority} />
          <DetailFact label="Location" value={complaint.address ?? 'Not provided'} />
          {complaint.latitude !== null && complaint.longitude !== null && (
            <DetailFact
              label="Coordinates"
              value={`${complaint.latitude.toFixed(5)}, ${complaint.longitude.toFixed(5)}${complaint.location_accuracy_m != null ? ` (±${Math.round(complaint.location_accuracy_m)} m)` : ''}`}
            />
          )}
          <DetailFact
            label="Ward match"
            value={`${complaint.ward_match_method.replaceAll('_', ' ')} ${complaint.ward_verified ? '· Verified' : '· Unverified'}`}
          />
        </div>
      </Card>

      {complaint.latitude !== null && complaint.longitude !== null && (
        <Card>
          <h3 className="font-display text-ink text-lg font-semibold">
            Complaint location
          </h3>
          <div className="mt-4">
            <ComplaintLocationMap
              points={[
                {
                  id: complaint.id,
                  latitude: complaint.latitude,
                  longitude: complaint.longitude,
                  title: complaint.complaint_number,
                  description: complaint.address ?? undefined,
                  status: complaint.status,
                  accuracyMeters: complaint.location_accuracy_m,
                  updatedAt: complaint.created_at,
                  tone: 'citizen',
                },
              ]}
            />
          </div>
        </Card>
      )}

      <Card>
        <h3 className="font-display text-ink text-lg font-semibold">
          Report description
        </h3>
        <p className="text-mist mt-3 text-sm leading-7 whitespace-pre-wrap">
          {complaint.description}
        </p>
        {complaint.rejection_reason && (
          <div className="border-danger/20 bg-danger/[0.05] mt-5 rounded-xl border p-4">
            <p className="text-danger text-xs font-semibold uppercase">
              Administrator update
            </p>
            <p className="text-mist mt-2 text-sm leading-6">
              {complaint.rejection_reason}
            </p>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-ink text-lg font-semibold">Photographs</h3>
            <p className="text-muted mt-1 text-xs">
              Evidence attached to this complaint.
            </p>
          </div>
          <span className="text-muted text-xs">{detail.images.length} files</span>
        </div>
        {detail.evidenceWarnings > 0 && (
          <p className="text-warning mt-4 text-xs" role="status">
            {detail.evidenceWarnings} evidence file(s) could not be opened. Refresh to try
            again.
          </p>
        )}
        {detail.images.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              description="No complaint photographs were attached."
              title="No photographs"
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {detail.images.map((image, index) =>
              image.url ? (
                <a
                  className="border-line bg-abyss block overflow-hidden rounded-xl border"
                  href={image.url}
                  key={image.id}
                  rel="noreferrer"
                  target="_blank"
                >
                  <img
                    alt={`Evidence ${index + 1} for complaint ${complaint.complaint_number}`}
                    className="h-52 w-full object-cover"
                    loading="lazy"
                    src={image.url}
                  />
                  <span className="text-muted block px-3 py-2 text-xs">
                    Added {formatDashboardDate(image.created_at)}
                  </span>
                </a>
              ) : (
                <div
                  className="border-line bg-abyss text-muted flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border text-xs"
                  key={image.id}
                >
                  <ImageOff aria-hidden="true" size={20} />
                  Evidence unavailable
                </div>
              ),
            )}
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">CITIZEN TRACKING TIMELINE</p>
            <h3 className="font-display text-ink mt-1 text-lg font-semibold">
              From report to verified resolution
            </h3>
          </div>
          <span className="text-muted text-xs">Read-only authenticated updates</span>
        </div>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {getCitizenMilestones(detail).map((milestone) => (
            <li
              className={`rounded-xl border p-3 text-xs ${
                milestone.state === 'completed'
                  ? 'border-neon/40 bg-neon/10'
                  : milestone.state === 'current'
                    ? 'border-sky-500/40 bg-sky-500/10'
                    : 'border-line bg-abyss'
              }`}
              key={milestone.label}
            >
              <div className="flex items-start gap-2">
                <CheckCircle2
                  aria-hidden="true"
                  className={
                    milestone.state === 'completed'
                      ? 'text-neon'
                      : milestone.state === 'current'
                        ? 'text-sky-500'
                        : 'text-muted'
                  }
                  size={14}
                />
                <span className="text-ink font-semibold">{milestone.label}</span>
              </div>
              <p className="text-muted mt-2 text-[11px]">
                {milestone.timestamp
                  ? format(new Date(milestone.timestamp), 'MMM d · h:mm a')
                  : milestone.state === 'current'
                    ? 'Current stage'
                    : 'Pending'}
              </p>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">COMPLAINT TRACKING PROGRESS</p>
            <h3 className="font-display text-ink mt-1 text-lg font-semibold">
              Live Workflow Tracker
            </h3>
          </div>
          <span className="text-muted inline-flex items-center gap-1.5 text-xs">
            <Lock aria-hidden="true" className="text-neon" size={13} />
            Read-only citizen view · Protected against external edits
          </span>
        </div>
        <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {buildComplaintTrackingSteps(complaint.status, detail.timeline).map((step) => (
            <li
              className={`rounded-xl border p-3 text-xs ${
                step.state === 'completed'
                  ? 'border-neon/40 bg-neon/10'
                  : step.state === 'current'
                    ? 'border-sky-500/40 bg-sky-500/10'
                    : step.state === 'rejected'
                      ? 'border-danger/40 bg-danger/10'
                      : 'border-line bg-abyss'
              }`}
              key={step.key}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2
                  aria-hidden="true"
                  className={
                    step.state === 'completed'
                      ? 'text-neon'
                      : step.state === 'current'
                        ? 'text-sky-500'
                        : step.state === 'rejected'
                          ? 'text-danger'
                          : 'text-muted'
                  }
                  size={14}
                />
                <span className="text-ink">{step.label}</span>
              </div>
              <p className="text-muted mt-1 text-[11px]">
                {step.timestamp
                  ? format(new Date(step.timestamp), 'MMM d · h:mm a')
                  : step.state === 'upcoming'
                    ? 'Pending'
                    : 'Active stage'}
              </p>
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <h3 className="font-display text-ink text-lg font-semibold">Status timeline</h3>
        {detail.timeline.length === 0 ? (
          <p className="text-muted mt-4 text-sm">No status updates are available yet.</p>
        ) : (
          <ol className="mt-5 grid gap-0">
            {detail.timeline.map((event, index) => (
              <li className="relative flex gap-4 pb-6 last:pb-0" key={event.id}>
                {index < detail.timeline.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="bg-line-bright absolute top-7 left-[0.7rem] h-full w-px"
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`relative z-10 mt-1 size-6 shrink-0 rounded-full border ${
                    event.new_status === 'resolved'
                      ? 'border-neon/40 bg-neon/15'
                      : 'border-line-bright bg-panel-raised'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge tone={getComplaintStatusTone(event.new_status)}>
                      {formatComplaintStatus(event.new_status)}
                    </StatusBadge>
                    <time className="text-muted text-xs" dateTime={event.changed_at}>
                      {format(new Date(event.changed_at), 'MMM d, yyyy · h:mm a')}
                    </time>
                  </div>
                  {event.change_reason && (
                    <p className="text-mist mt-2 text-sm leading-6">
                      {event.change_reason}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card>
        <h3 className="font-display text-ink text-lg font-semibold">
          Collection & resolution
        </h3>
        {detail.collectionRecords.length === 0 ? (
          <p className="text-mist mt-3 text-sm leading-6">
            Collection notes and evidence will appear here when the complaint is resolved.
          </p>
        ) : (
          <div className="mt-4 grid gap-4">
            {detail.collectionRecords.map((record) => (
              <div className="border-line bg-abyss rounded-xl border p-4" key={record.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-ink text-sm font-semibold">
                    {record.waste_quantity.toLocaleString()} {record.quantity_unit}{' '}
                    collected
                  </p>
                  {record.completed_at && (
                    <time className="text-muted text-xs" dateTime={record.completed_at}>
                      Completed {formatDashboardDate(record.completed_at)}
                    </time>
                  )}
                </div>
                {record.collection_remarks && (
                  <p className="text-mist mt-3 text-sm leading-6">
                    {record.collection_remarks}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-3">
                  {record.beforeUrl && (
                    <a
                      className="text-neon hover:text-ink text-xs underline"
                      href={record.beforeUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      View before photo
                    </a>
                  )}
                  {record.afterUrl && (
                    <a
                      className="text-neon hover:text-ink text-xs underline"
                      href={record.afterUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      View after photo
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="text-muted mt-4 flex items-start gap-2 text-xs leading-5">
          <MapPin aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
          Worker identity and private assignment details are available only to authorized
          operations staff.
        </p>
      </Card>

      {(complaint.status === 'resolved' || complaint.status === 'rejected') && (
        <Card className="grid gap-4">
          {complaint.status === 'resolved' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-ink text-base font-semibold">
                  How did we do?
                </h3>
                {detail.feedback ? (
                  <p className="text-mist mt-1 text-sm">
                    You rated this resolution {detail.feedback.rating} out of 5.
                  </p>
                ) : (
                  <p className="text-mist mt-1 text-sm">
                    Your feedback helps improve collection service.
                  </p>
                )}
              </div>
              {!detail.feedback && (
                <Button onClick={onGiveFeedback} size="sm">
                  Rate this resolution
                </Button>
              )}
            </div>
          )}

          <div
            className={complaint.status === 'resolved' ? 'border-line border-t pt-4' : ''}
          >
            <h3 className="font-display text-ink text-base font-semibold">
              Issue not resolved or need another review?
            </h3>
            <p className="text-muted mt-1 text-xs leading-5">
              You can reopen this {complaint.status} complaint with a clear explanation to
              alert the ward administrator.
            </p>
            {reopenError && (
              <p className="text-danger mt-2 text-xs" role="alert">
                {reopenError}
              </p>
            )}
            {reopenMessage && (
              <p className="text-neon mt-2 text-xs" role="status">
                {reopenMessage}
              </p>
            )}
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <label className="grid gap-1.5">
                <span className="text-mist text-xs font-medium">
                  Reason for reopening
                </span>
                <input
                  className="border-line bg-abyss text-ink h-10 rounded-xl border px-3 text-sm"
                  maxLength={1000}
                  onChange={(e) => setReopenReason(e.currentTarget.value)}
                  placeholder="Describe why cleanup needs attention again"
                  value={reopenReason}
                />
              </label>
              <Button
                disabled={reopenReason.trim().length < 3}
                leadingIcon={<RotateCcw aria-hidden="true" size={14} />}
                loading={reopenBusy}
                onClick={() => void handleReopen()}
                size="sm"
                type="button"
                variant="secondary"
              >
                Reopen complaint
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}

function DetailFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-muted text-xs">{label}</p>
      <p className="text-mist mt-1 text-sm break-words capitalize">{value}</p>
    </div>
  )
}

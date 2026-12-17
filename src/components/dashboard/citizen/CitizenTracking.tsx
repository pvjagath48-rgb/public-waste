import { useEffect, useState } from 'react'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import {
  listCitizenComplaints,
  type ComplaintRecord,
} from '../../../services/citizenService.ts'
import { buildComplaintTrackingSteps } from '../../../utils/complaintReportingRules.ts'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { formatComplaintStatus, getComplaintStatusTone } from './citizenUi.ts'

export function CitizenTracking({
  onOpenComplaint,
  userId,
}: {
  onOpenComplaint: (complaintId: string) => void
  userId: string
}) {
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([])
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    void listCitizenComplaints(userId, {
      search: '',
      status: 'all',
      offset: 0,
      limit: 100,
    })
      .then((result) => {
        if (active) {
          setComplaints(result.complaints)
          setError(null)
          setLoadedKey(`${userId}:${revision}`)
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(getFriendlyAuthError(requestError))
          setLoadedKey(`${userId}:${revision}`)
        }
      })
    return () => {
      active = false
    }
  }, [revision, userId])

  const loading = loadedKey !== `${userId}:${revision}`
  if (loading) {
    return (
      <Card aria-busy="true">
        <p className="text-muted py-10 text-center text-sm">
          Loading your complaint tracking…
        </p>
      </Card>
    )
  }
  if (error) {
    return (
      <ErrorState
        description={error}
        onRetry={() => {
          setError(null)
          setRevision((value) => value + 1)
        }}
      />
    )
  }
  if (!complaints.length) {
    return (
      <EmptyState
        description="Submit a waste report to track verification, assignment, collection, and resolution here."
        title="No complaints to track"
      />
    )
  }

  return (
    <div className="grid gap-4">
      <Card>
        <p className="text-muted text-sm leading-6">
          Select any complaint to view its full read-only timeline, GPS location,
          photographs, collection evidence, and feedback status.
        </p>
      </Card>
      {complaints.map((complaint) => {
        const steps = buildComplaintTrackingSteps(complaint.status, [])
        const currentStep = steps.find((step) => step.state === 'current') ?? steps.at(-1)
        return (
          <Card className="grid gap-4" key={complaint.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-neon text-xs font-semibold tracking-wide">
                  {complaint.complaint_number}
                </p>
                <h2 className="font-display text-ink mt-1 truncate text-lg font-semibold">
                  {complaint.title}
                </h2>
                <p className="text-muted mt-1 text-xs">
                  Submitted {new Date(complaint.created_at).toLocaleDateString()}
                </p>
              </div>
              <StatusBadge tone={getComplaintStatusTone(complaint.status)}>
                {formatComplaintStatus(complaint.status)}
              </StatusBadge>
            </div>
            <div className="grid gap-2 sm:grid-cols-6">
              {steps.map((step) => (
                <div
                  className={`rounded-xl border p-2.5 text-xs ${step.state === 'completed' ? 'border-neon/40 bg-neon/10' : step.state === 'current' ? 'border-info/40 bg-info/10' : 'border-line bg-abyss'}`}
                  key={step.key}
                >
                  <p className="text-ink font-semibold">{step.label}</p>
                  <p className="text-muted mt-1">
                    {step.state === 'completed'
                      ? 'Complete'
                      : step.state === 'current'
                        ? 'Current'
                        : 'Pending'}
                  </p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted text-xs">
                Current stage:{' '}
                <span className="text-ink font-semibold">
                  {currentStep?.label ?? formatComplaintStatus(complaint.status)}
                </span>
              </p>
              <Button onClick={() => onOpenComplaint(complaint.id)} size="sm">
                Open full tracking
              </Button>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

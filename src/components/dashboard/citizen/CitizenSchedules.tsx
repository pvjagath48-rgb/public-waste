import { CalendarDays, Clock3, MapPin } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  listCollectionSchedules,
  type CollectionSchedule,
} from '../../../services/citizenService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { formatDashboardDate, formatDashboardTime } from './citizenUi.ts'

interface ScheduleLoadState {
  schedules: CollectionSchedule[]
  error: string | null
}

export function CitizenSchedules() {
  const [loadState, setLoadState] = useState<ScheduleLoadState | null>(null)
  const [wardFilter, setWardFilter] = useState('all')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    void listCollectionSchedules()
      .then((schedules) => {
        if (active) setLoadState({ schedules, error: null })
      })
      .catch((error: unknown) => {
        if (active) setLoadState({ schedules: [], error: getFriendlyAuthError(error) })
      })
    return () => {
      active = false
    }
  }, [revision])

  const wards = useMemo(() => {
    const wardMap = new Map(
      (loadState?.schedules ?? []).map((schedule) => [
        schedule.wardId,
        { id: schedule.wardId, label: `${schedule.wardNumber} · ${schedule.wardName}` },
      ]),
    )
    return [...wardMap.values()]
  }, [loadState?.schedules])

  if (!loadState) {
    return (
      <Card aria-busy="true">
        <p className="text-mist py-12 text-center text-sm" role="status">
          Loading collection schedules…
        </p>
      </Card>
    )
  }
  if (loadState.error) {
    return (
      <ErrorState
        description={loadState.error}
        onRetry={() => setRevision((value) => value + 1)}
      />
    )
  }

  const visibleSchedules =
    wardFilter === 'all'
      ? loadState.schedules
      : loadState.schedules.filter((schedule) => schedule.wardId === wardFilter)

  return (
    <div className="grid gap-5">
      {wards.length > 1 && (
        <Card className="max-w-sm">
          <SelectField
            label="Filter by ward"
            onChange={(event) => setWardFilter(event.currentTarget.value)}
            options={[
              { label: 'All wards', value: 'all' },
              ...wards.map((ward) => ({ label: ward.label, value: ward.id })),
            ]}
            value={wardFilter}
          />
        </Card>
      )}
      {visibleSchedules.length === 0 ? (
        <EmptyState
          description="There are no upcoming published collection schedules for this selection."
          title="No upcoming schedules"
        />
      ) : (
        <div className="grid gap-3">
          {visibleSchedules.map((schedule) => (
            <Card
              className="flex flex-col gap-4 sm:flex-row sm:items-center"
              key={schedule.id}
            >
              <span className="border-line bg-abyss text-neon flex size-12 shrink-0 items-center justify-center rounded-2xl border">
                <CalendarDays aria-hidden="true" size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-ink font-semibold">{schedule.categoryName}</h3>
                {schedule.vehicleNumber && (
                  <p className="text-muted mt-0.5 text-xs">
                    Vehicle: {schedule.vehicleNumber}
                  </p>
                )}
                <p className="text-mist mt-1 flex items-center gap-1.5 text-sm">
                  <MapPin aria-hidden="true" size={14} />
                  Ward {schedule.wardNumber} · {schedule.wardName}
                </p>
                {schedule.collectionArea && (
                  <p className="text-muted mt-1 text-xs">
                    Area: {schedule.collectionArea}
                  </p>
                )}
                {schedule.latitude !== null && schedule.longitude !== null && (
                  <a
                    className="text-neon mt-2 inline-block text-xs font-semibold"
                    href={`https://www.google.com/maps/dir/?api=1&destination=${schedule.latitude},${schedule.longitude}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    View mapped location
                  </a>
                )}
              </div>
              <div className="border-line flex shrink-0 items-center gap-4 border-t pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
                <div>
                  <p className="text-mist text-sm font-medium">
                    {formatDashboardDate(`${schedule.scheduledDate}T00:00:00`)}
                  </p>
                  <p className="text-muted mt-1 flex items-center gap-1.5 text-xs">
                    <Clock3 aria-hidden="true" size={13} />
                    {formatDashboardTime(schedule.scheduledTime)}
                  </p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="text-muted text-xs leading-5">
        Schedule information is published by city operations and may be updated.
      </p>
    </div>
  )
}

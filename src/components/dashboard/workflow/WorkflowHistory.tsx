import { format, isValid } from 'date-fns'
import type {
  AssignmentHistoryEntry,
  WorkflowHistoryEntry,
} from '../../../services/complaintWorkflowService.ts'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'

function formatEventDate(value: string): string {
  const date = new Date(value)
  return isValid(date) ? format(date, 'MMM d, yyyy · h:mm a') : 'Date unavailable'
}

export function StatusHistory({ events }: { events: WorkflowHistoryEntry[] }) {
  return (
    <Card>
      <h3 className="font-display text-ink text-lg font-semibold">Status history</h3>
      {events.length ? (
        <ol className="mt-4 grid gap-3">
          {events.map((event) => (
            <li className="border-line bg-abyss rounded-xl border p-4" key={event.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge>{event.new_status.replaceAll('_', ' ')}</StatusBadge>
                <time className="text-muted text-xs" dateTime={event.changed_at}>
                  {formatEventDate(event.changed_at)}
                </time>
              </div>
              <p className="text-mist mt-3 text-xs">
                {event.old_status
                  ? `${event.old_status.replaceAll('_', ' ')} → ${event.new_status.replaceAll('_', ' ')}`
                  : 'Complaint submitted'}
                {' · '}
                {event.actor_name}
              </p>
              {event.change_reason && (
                <p className="text-muted mt-2 text-sm leading-6">{event.change_reason}</p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <div className="mt-4">
          <EmptyState
            description="State changes will be recorded here."
            title="No updates"
          />
        </div>
      )}
    </Card>
  )
}

export function AssignmentHistory({ events }: { events: AssignmentHistoryEntry[] }) {
  return (
    <Card>
      <h3 className="font-display text-ink text-lg font-semibold">Assignment history</h3>
      {events.length ? (
        <ol className="mt-4 grid gap-3">
          {events.map((event) => (
            <li className="border-line bg-abyss rounded-xl border p-4" key={event.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge
                  tone={
                    event.action === 'completed'
                      ? 'success'
                      : event.action === 'cancelled'
                        ? 'danger'
                        : event.action === 'started'
                          ? 'info'
                          : 'warning'
                  }
                >
                  {event.action}
                </StatusBadge>
                <time className="text-muted text-xs" dateTime={event.changed_at}>
                  {formatEventDate(event.changed_at)}
                </time>
              </div>
              <p className="text-mist mt-3 text-xs">
                {event.worker_name} · {event.employee_number} · {event.actor_name}
              </p>
              {event.change_reason && (
                <p className="text-muted mt-2 text-sm leading-6">{event.change_reason}</p>
              )}
              <p className="text-muted mt-2 font-mono text-[0.65rem]">
                Task {event.task_id}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mt-4">
          <EmptyState
            description="Worker assignments and task changes will be recorded here."
            title="No assignments yet"
          />
        </div>
      )}
    </Card>
  )
}

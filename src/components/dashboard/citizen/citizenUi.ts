import { format, isValid, parseISO } from 'date-fns'
import type { ComplaintStatus } from '../../../services/citizenService.ts'
import type { StatusTone } from '../../ui/StatusBadge.tsx'

export function formatComplaintStatus(status: ComplaintStatus): string {
  return status.replaceAll('_', ' ')
}

export function getComplaintStatusTone(status: ComplaintStatus): StatusTone {
  if (status === 'resolved') return 'success'
  if (status === 'rejected' || status === 'cancelled' || status === 'reopened')
    return 'danger'
  if (status === 'in_progress') return 'info'
  if (status === 'under_review' || status === 'assigned' || status === 'verified')
    return 'warning'
  return 'neutral'
}

export function formatDashboardDate(value: string): string {
  const date = parseISO(value)
  return isValid(date) ? format(date, 'MMM d, yyyy') : 'Date unavailable'
}

export function formatDashboardTime(value: string): string {
  const [hours, minutes] = value.split(':')
  if (!hours || !minutes) return value
  const date = new Date()
  date.setHours(Number(hours), Number(minutes), 0, 0)
  return format(date, 'h:mm a')
}

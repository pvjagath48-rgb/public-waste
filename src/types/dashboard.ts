export type ComplaintPriority = 'low' | 'normal' | 'high' | 'urgent'

export type WorkflowStatus =
  | 'submitted'
  | 'verified'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'rejected'
  | 'cancelled'

export type AdminDashboardScope = 'super_admin' | 'ward_admin'

export interface DashboardStatMetric {
  label: string
  value: number | string
  hint?: string
}

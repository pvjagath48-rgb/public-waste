import {
  BarChart3,
  CheckCircle2,
  Edit3,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  setSuperAdminWorkerStatus,
  updateAdminWorkerDetails,
  type AdminWard,
  type AdminWorker,
} from '../../../services/adminService.ts'
import { getFriendlyWorkflowError } from '../../../services/authErrors.ts'
import { assignWorkerWard } from '../../../services/complaintWorkflowService.ts'
import {
  computeWorkerCompletionRate,
  computeWorkerPerformanceSummary,
  workerEditSchema,
  type WorkerAvailabilityStatus,
} from '../../../utils/workerManagementRules.ts'
import { ConfirmModal } from '../../common/ConfirmModal.tsx'
import { FormMessageBanner } from '../../forms/FormMessageBanner.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { DataTable, type DataTableColumn } from '../../ui/DataTable.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { StatCard } from '../shared/StatCard.tsx'
import { CreateStaffAccountCard } from './CreateStaffAccountCard.tsx'

interface WorkerManagementModuleProps {
  state: { data: AdminWorker[] | null; error: string | null }
  wards: AdminWard[] | null
  isSuperAdmin: boolean
  onChanged: () => void
  onOpenComplaints?: () => void
  onOpenAnalytics?: () => void
}

function WorkerEditCard({
  worker,
  wardLabel,
  onCancel,
  onSaved,
}: {
  worker: AdminWorker
  wardLabel: string
  onCancel: () => void
  onSaved: (message: string) => void
}) {
  const [fullName, setFullName] = useState(worker.profile.full_name ?? '')
  const [phone, setPhone] = useState(worker.profile.phone ?? '')
  const [address, setAddress] = useState(worker.profile.address ?? '')
  const [employeeNumber, setEmployeeNumber] = useState(worker.employee_number)
  const [availabilityStatus, setAvailabilityStatus] = useState<WorkerAvailabilityStatus>(
    worker.availability_status,
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSave() {
    setError(null)
    const validated = workerEditSchema.safeParse({
      workerId: worker.id,
      fullName,
      phone,
      address,
      employeeNumber,
      availabilityStatus,
    })
    if (!validated.success) {
      setError(validated.error.issues[0]?.message ?? 'Enter valid worker details.')
      return
    }
    setSaving(true)
    try {
      await updateAdminWorkerDetails(validated.data)
      onSaved(
        `Updated worker profile for ${validated.data.fullName} (${validated.data.employeeNumber}).`,
      )
    } catch (err) {
      setError(getFriendlyWorkflowError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="grid gap-4 border-emerald-500/30 bg-emerald-500/5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="eyebrow">EDIT WORKER PROFILE</p>
          <h3 className="font-display text-ink mt-1 text-base font-semibold">
            {worker.profile.full_name ?? worker.profile.email} · {worker.employee_number}
          </h3>
          <p className="text-muted mt-0.5 text-xs">
            Email: {worker.profile.email} · Assigned Ward: {wardLabel}
          </p>
        </div>
        <Button
          aria-label="Close edit panel"
          leadingIcon={<X aria-hidden="true" size={14} />}
          onClick={onCancel}
          size="sm"
          variant="ghost"
        >
          Cancel
        </Button>
      </div>

      {error && <FormMessageBanner tone="error">{error}</FormMessageBanner>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <TextField
          label="Full name"
          maxLength={160}
          onChange={(e) => setFullName(e.currentTarget.value)}
          value={fullName}
        />
        <TextField
          label="Employee number"
          maxLength={64}
          onChange={(e) => setEmployeeNumber(e.currentTarget.value)}
          value={employeeNumber}
        />
        <SelectField
          label="Availability status"
          onChange={(e) =>
            setAvailabilityStatus(e.currentTarget.value as WorkerAvailabilityStatus)
          }
          options={[
            { label: 'Available (on duty)', value: 'available' },
            { label: 'On leave', value: 'on_leave' },
            { label: 'Unavailable', value: 'unavailable' },
          ]}
          value={availabilityStatus}
        />
        <TextField
          label="Mobile number"
          maxLength={32}
          onChange={(e) => setPhone(e.currentTarget.value)}
          placeholder="+91 98765 43210"
          type="tel"
          value={phone}
        />
        <div className="sm:col-span-2">
          <TextField
            label="Base / residential address"
            maxLength={500}
            onChange={(e) => setAddress(e.currentTarget.value)}
            placeholder="Ward office or field depot address"
            value={address}
          />
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onCancel} size="sm" type="button" variant="secondary">
          Discard
        </Button>
        <Button
          loading={saving}
          onClick={() => void handleSave()}
          size="sm"
          type="button"
        >
          Save worker details
        </Button>
      </div>
    </Card>
  )
}

export function WorkerManagementModule({
  state,
  wards,
  isSuperAdmin,
  onChanged,
  onOpenComplaints,
  onOpenAnalytics,
}: WorkerManagementModuleProps) {
  const [showRegister, setShowRegister] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [wardFilter, setWardFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [editingWorker, setEditingWorker] = useState<AdminWorker | null>(null)
  const [statusTarget, setStatusTarget] = useState<{
    worker: AdminWorker
    nextStatus: 'active' | 'suspended'
  } | null>(null)
  const [banner, setBanner] = useState<{
    tone: 'success' | 'error'
    text: string
  } | null>(null)

  const wardById = useMemo(
    () =>
      new Map((wards ?? []).map((w) => [w.id, `Ward ${w.ward_number} · ${w.ward_name}`])),
    [wards],
  )

  const summary = useMemo(
    () => computeWorkerPerformanceSummary(state.data ?? []),
    [state.data],
  )

  const filteredWorkers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return (state.data ?? []).filter((worker) => {
      if (wardFilter === 'unassigned' && worker.ward_id !== null) return false
      if (
        wardFilter !== 'all' &&
        wardFilter !== 'unassigned' &&
        worker.ward_id !== wardFilter
      ) {
        return false
      }
      if (statusFilter !== 'all' && worker.profile.account_status !== statusFilter) {
        return false
      }
      if (!query) return true
      const haystack = [
        worker.profile.full_name ?? '',
        worker.profile.email,
        worker.profile.phone ?? '',
        worker.employee_number,
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
  }, [searchQuery, state.data, statusFilter, wardFilter])

  async function updateWorkerWard(workerId: string, nextWardId: string) {
    setBusyId(workerId)
    setBanner(null)
    try {
      await assignWorkerWard(workerId, nextWardId || null)
      setBanner({
        tone: 'success',
        text: nextWardId
          ? `Assigned worker to ${wardById.get(nextWardId) ?? 'selected ward'}.`
          : 'Unassigned worker from ward.',
      })
      onChanged()
    } catch (err) {
      setBanner({ tone: 'error', text: getFriendlyWorkflowError(err) })
    } finally {
      setBusyId(null)
    }
  }

  async function confirmStatusChange() {
    if (!statusTarget) return
    const { worker, nextStatus } = statusTarget
    setStatusTarget(null)
    setBusyId(worker.id)
    setBanner(null)
    try {
      await setSuperAdminWorkerStatus({
        workerId: worker.id,
        accountStatus: nextStatus,
      })
      setBanner({
        tone: 'success',
        text:
          nextStatus === 'suspended'
            ? `Deactivated worker account for ${worker.profile.full_name ?? worker.employee_number}.`
            : `Reactivated worker account for ${worker.profile.full_name ?? worker.employee_number}.`,
      })
      onChanged()
    } catch (err) {
      setBanner({ tone: 'error', text: getFriendlyWorkflowError(err) })
    } finally {
      setBusyId(null)
    }
  }

  const columns: DataTableColumn<AdminWorker>[] = [
    {
      key: 'worker',
      header: 'Worker & Contact',
      cell: (row) => (
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-ink font-medium">
              {row.profile.full_name ?? 'Unnamed worker'}
            </p>
            <span className="border-line text-muted rounded-md border px-1.5 py-0.5 font-mono text-[11px]">
              {row.employee_number}
            </span>
          </div>
          <p className="text-muted text-xs">{row.profile.email}</p>
          <p className="text-muted text-xs">
            {row.profile.phone ? `Tel: ${row.profile.phone}` : 'No mobile number'}
          </p>
        </div>
      ),
    },
    {
      key: 'ward',
      header: 'Assigned ward',
      cell: (row) =>
        isSuperAdmin ? (
          <select
            aria-label={`Ward for ${row.employee_number}`}
            className="border-line bg-abyss text-ink rounded-lg border px-2 py-1.5 text-xs"
            disabled={busyId === row.id}
            onChange={(e) => void updateWorkerWard(row.id, e.currentTarget.value)}
            value={row.ward_id ?? ''}
          >
            <option value="">Unassigned</option>
            {(wards ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {wardById.get(w.id)}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-ink text-xs font-medium">
            {row.ward_id ? (wardById.get(row.ward_id) ?? 'Assigned ward') : 'Unassigned'}
          </span>
        ),
    },
    {
      key: 'status',
      header: 'Employment & Duty',
      cell: (row) => (
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge
            tone={row.profile.account_status === 'active' ? 'success' : 'danger'}
          >
            {row.profile.account_status}
          </StatusBadge>
          <StatusBadge
            tone={
              row.availability_status === 'available'
                ? 'success'
                : row.availability_status === 'on_leave'
                  ? 'info'
                  : 'warning'
            }
          >
            {row.availability_status.replaceAll('_', ' ')}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: 'performance',
      header: 'Tasks & Completion',
      cell: (row) => {
        const rate = computeWorkerCompletionRate(row.active_tasks, row.completed_tasks)
        return (
          <div className="space-y-0.5 text-xs">
            <p className="text-ink font-medium">
              {row.completed_tasks} completed · {row.active_tasks} active
            </p>
            <p className="text-muted">
              Completion rate: {rate !== null ? `${rate}%` : 'No tasks yet'}
            </p>
          </div>
        )
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => {
        const isSuspended = row.profile.account_status !== 'active'
        return (
          <div className="flex flex-wrap gap-1.5">
            <Button
              disabled={busyId === row.id}
              leadingIcon={<Edit3 aria-hidden="true" size={14} />}
              onClick={() => setEditingWorker(row)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Edit
            </Button>
            {isSuperAdmin && (
              <Button
                disabled={busyId === row.id}
                leadingIcon={
                  isSuspended ? (
                    <ShieldCheck aria-hidden="true" size={14} />
                  ) : (
                    <ShieldAlert aria-hidden="true" size={14} />
                  )
                }
                onClick={() =>
                  setStatusTarget({
                    worker: row,
                    nextStatus: isSuspended ? 'active' : 'suspended',
                  })
                }
                size="sm"
                type="button"
                variant="secondary"
              >
                {isSuspended ? 'Reactivate' : 'Deactivate'}
              </Button>
            )}
          </div>
        )
      },
    },
  ]

  if (state.error) {
    return <ErrorState description={state.error} />
  }

  if (!state.data) {
    return (
      <Card aria-busy="true">
        <p className="text-muted py-8 text-center text-sm" role="status">
          Loading worker records…
        </p>
      </Card>
    )
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={isSuperAdmin ? 'Registered workers' : 'Assigned ward workers'}
          tone="text-neon"
          value={summary.totalWorkers}
        />
        <StatCard label="Available on duty" value={summary.availableWorkers} />
        <StatCard
          label="Active field tasks"
          tone="text-warning"
          value={summary.assignedTasksTotal}
        />
        <StatCard
          label="Completed tasks"
          tone="text-neon"
          value={
            summary.overallCompletionRate !== null
              ? `${summary.completedTasksTotal} (${summary.overallCompletionRate}%)`
              : summary.completedTasksTotal
          }
        />
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">FIELD WORKFORCE OPERATIONS</p>
          <h2 className="font-display text-ink mt-1 text-lg font-semibold">
            {isSuperAdmin ? 'All Municipal Field Workers' : 'Local Ward Field Workers'}
          </h2>
          <p className="text-muted mt-0.5 text-xs">
            {isSuperAdmin
              ? 'Register workers, edit contact details, deactivate accounts, assign/reassign wards, and monitor completion metrics.'
              : 'View workers assigned to your ward, keep contact details updated, and track local task completion.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            leadingIcon={<UserPlus aria-hidden="true" size={16} />}
            onClick={() => setShowRegister((prev) => !prev)}
            size="sm"
            type="button"
            variant={showRegister ? 'secondary' : 'primary'}
          >
            {showRegister ? 'Hide registration form' : 'Register worker'}
          </Button>
          {onOpenComplaints && (
            <Button
              leadingIcon={<CheckCircle2 aria-hidden="true" size={16} />}
              onClick={onOpenComplaints}
              size="sm"
              type="button"
              variant="secondary"
            >
              Assign complaint tasks
            </Button>
          )}
          {onOpenAnalytics && (
            <Button
              leadingIcon={<BarChart3 aria-hidden="true" size={16} />}
              onClick={onOpenAnalytics}
              size="sm"
              type="button"
              variant="secondary"
            >
              Worker performance
            </Button>
          )}
        </div>
      </Card>

      {banner && <FormMessageBanner tone={banner.tone}>{banner.text}</FormMessageBanner>}

      {showRegister && (
        <CreateStaffAccountCard
          isSuperAdmin={isSuperAdmin}
          lockedRole="worker"
          onCreated={() => {
            onChanged()
          }}
          wards={wards}
        />
      )}

      {editingWorker && (
        <WorkerEditCard
          key={editingWorker.id}
          onCancel={() => setEditingWorker(null)}
          onSaved={(message) => {
            setEditingWorker(null)
            setBanner({ tone: 'success', text: message })
            onChanged()
          }}
          wardLabel={
            editingWorker.ward_id
              ? (wardById.get(editingWorker.ward_id) ?? 'Assigned ward')
              : 'Unassigned'
          }
          worker={editingWorker}
        />
      )}

      <Card className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="Search workers"
          onChange={(e) => setSearchQuery(e.currentTarget.value)}
          placeholder="Name, email, mobile, employee #"
          value={searchQuery}
        />
        <SelectField
          label="Filter by ward"
          onChange={(e) => setWardFilter(e.currentTarget.value)}
          options={[
            { label: 'All wards in scope', value: 'all' },
            ...(isSuperAdmin
              ? [{ label: 'Unassigned workers', value: 'unassigned' }]
              : []),
            ...(wards ?? []).map((w) => ({
              label: wardById.get(w.id) ?? w.ward_name,
              value: w.id,
            })),
          ]}
          value={wardFilter}
        />
        <SelectField
          label="Account status"
          onChange={(e) => setStatusFilter(e.currentTarget.value)}
          options={[
            { label: 'All statuses', value: 'all' },
            { label: 'Active', value: 'active' },
            { label: 'Suspended', value: 'suspended' },
            { label: 'Disabled', value: 'disabled' },
          ]}
          value={statusFilter}
        />
      </Card>

      {filteredWorkers.length ? (
        <Card className="overflow-hidden p-0">
          <DataTable
            caption="Municipal field workers"
            columns={columns}
            getRowKey={(row) => row.id}
            rows={filteredWorkers}
          />
        </Card>
      ) : (
        <EmptyState
          title="No matching workers"
          description={
            state.data.length === 0
              ? 'Use Register worker above to create an administrator-managed field worker account.'
              : 'Clear your search or ward filters to view all workers in scope.'
          }
        />
      )}

      <ConfirmModal
        confirmLabel={
          statusTarget?.nextStatus === 'suspended'
            ? 'Deactivate worker'
            : 'Reactivate worker'
        }
        description={
          statusTarget?.nextStatus === 'suspended'
            ? `Suspend ${statusTarget.worker.profile.full_name ?? statusTarget.worker.employee_number}? They will no longer be able to access worker routes or share live GPS until reactivated.`
            : `Restore active portal access for ${statusTarget?.worker.profile.full_name ?? statusTarget?.worker.employee_number}?`
        }
        onClose={() => setStatusTarget(null)}
        onConfirm={() => void confirmStatusChange()}
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'suspended'
            ? 'Deactivate worker account'
            : 'Reactivate worker account'
        }
      />
    </div>
  )
}

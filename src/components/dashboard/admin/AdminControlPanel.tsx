import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../context/useAuth.ts'
import {
  assignWardAdminToWard,
  getAdminStats,
  listAdminActivityLogs,
  listAdminCategories,
  listAdminProfiles,
  listAdminSchedules,
  listAdminSettings,
  listAdminWards,
  listAdminWorkers,
  listWardAdminAssignments,
  listWardCleanlinessRanking,
  saveAdminCategory,
  saveAdminSchedule,
  saveAdminSetting,
  setAdminProfileAccess,
  setSuperAdminUserRole,
  updateAdminProfileDetails,
  updateAdminSchedule,
  verifyAdminCitizenWard,
  type AdminActivityLog,
  type AdminCategory,
  type AdminProfile,
  type AdminSchedule,
  type AdminWard,
  type AdminWorker,
  type WardAdminAssignment,
  type WardCleanlinessRank,
} from '../../../services/adminService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import { isSuperAdminRole } from '../../../types/waste.ts'
import { ConfirmModal } from '../../common/ConfirmModal.tsx'
import { StatCard } from '../shared/StatCard.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { DataTable, type DataTableColumn } from '../../ui/DataTable.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { PageHeader } from '../../ui/PageHeader.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { AdminAnalytics } from './AdminAnalytics.tsx'
import { SuperAdminDashboard } from './SuperAdminDashboard.tsx'
import { WardAdminDashboard } from './WardAdminDashboard.tsx'
import { AdminComplaintManagement } from './AdminComplaintManagement.tsx'
import { AdminLiveMapAndRoutes, AdminSmartBinsModule } from './AdminSmartFeatures.tsx'
import { CreateStaffAccountCard } from './CreateStaffAccountCard.tsx'
import { WardManagementModule } from './WardManagementModule.tsx'
import { WorkerManagementModule } from './WorkerManagementModule.tsx'

type Section =
  | 'overview'
  | 'live_map'
  | 'smart_bins'
  | 'complaints'
  | 'wards'
  | 'users'
  | 'workers'
  | 'collection'
  | 'analytics'
  | 'categories'
  | 'activity'
  | 'settings'

const allSections: Array<{
  id: Section
  label: string
  superAdminOnly?: boolean
}> = [
  { id: 'overview', label: 'Overview' },
  { id: 'live_map', label: 'Live GPS & Routes' },
  { id: 'smart_bins', label: 'Smart Bins & QR' },
  { id: 'complaints', label: 'Complaints' },
  { id: 'wards', label: 'Wards & Boundaries' },
  { id: 'users', label: 'Users & Ward Admins' },
  { id: 'workers', label: 'Workers' },
  { id: 'collection', label: 'Schedules' },
  { id: 'analytics', label: 'Analytics & Reports' },
  { id: 'categories', label: 'Categories', superAdminOnly: true },
  { id: 'activity', label: 'Activity Logs' },
  { id: 'settings', label: 'Settings', superAdminOnly: true },
]

function useAdminData<T>(loader: () => Promise<T>, revision: number) {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({
    data: null,
    error: null,
  })
  useEffect(() => {
    let active = true
    void loader()
      .then((data) => {
        if (active) setState({ data, error: null })
      })
      .catch((error: unknown) => {
        if (active) setState({ data: null, error: getFriendlyAuthError(error) })
      })
    return () => {
      active = false
    }
  }, [loader, revision])
  return state
}

function ConfirmButton({
  label,
  onConfirm,
  disabled,
}: {
  label: string
  onConfirm: () => void
  disabled?: boolean
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)

  return (
    <>
      <Button
        disabled={disabled}
        onClick={() => setConfirmOpen(true)}
        size="sm"
        variant="secondary"
      >
        {label}
      </Button>
      <ConfirmModal
        confirmLabel={label}
        description={`Confirm that you want to ${label.toLowerCase()} this account access?`}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false)
          onConfirm()
        }}
        open={confirmOpen}
        title={`${label} account`}
      />
    </>
  )
}

function UsersModule({
  revision,
  isSuperAdmin,
  wards,
  assignments,
  onChanged,
}: {
  revision: number
  isSuperAdmin: boolean
  wards: AdminWard[] | null
  assignments: WardAdminAssignment[] | null
  onChanged: () => void
}) {
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<
    'all' | 'citizen' | 'worker' | 'ward_admin' | 'super_admin'
  >('all')
  const [page, setPage] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [wardAdminTargetId, setWardAdminTargetId] = useState('')
  const [assignWardId, setAssignWardId] = useState('')
  const [citizenWardTargetId, setCitizenWardTargetId] = useState('')
  const [citizenNewWardId, setCitizenNewWardId] = useState('')
  const [citizenCorrectionNote, setCitizenCorrectionNote] = useState('')
  const [citizenWardNotice, setCitizenWardNotice] = useState<string | null>(null)

  const loadProfiles = useCallback(
    () => listAdminProfiles(search, page * 20, 20, roleFilter),
    [page, roleFilter, search],
  )
  const state = useAdminData(loadProfiles, revision)
  const rows = state.data?.profiles ?? []

  async function updateAccess(profile: AdminProfile, status: 'active' | 'suspended') {
    setBusyId(profile.id)
    try {
      await setAdminProfileAccess(
        profile.id,
        profile.role === 'worker' ? 'worker' : 'citizen',
        status,
      )
      onChanged()
    } catch (error) {
      window.alert(getFriendlyAuthError(error))
    } finally {
      setBusyId(null)
    }
  }

  async function changeRole(
    profile: AdminProfile,
    nextRole: 'citizen' | 'ward_admin' | 'super_admin',
  ) {
    if (
      !window.confirm(`Change ${profile.email} role to ${nextRole.replace('_', ' ')}?`)
    ) {
      return
    }
    setBusyId(profile.id)
    try {
      await setSuperAdminUserRole(profile.id, nextRole)
      onChanged()
    } catch (error) {
      window.alert(getFriendlyAuthError(error))
    } finally {
      setBusyId(null)
    }
  }

  async function handleAssignWardAdmin(
    assign: boolean,
    profileId?: string,
    wardId?: string,
  ) {
    const pId = profileId ?? wardAdminTargetId
    const wId = wardId ?? assignWardId
    if (!pId || !wId) return
    setBusyId(pId)
    try {
      await assignWardAdminToWard({ profileId: pId, wardId: wId, assign })
      setWardAdminTargetId('')
      setAssignWardId('')
      onChanged()
    } catch (error) {
      window.alert(getFriendlyAuthError(error))
    } finally {
      setBusyId(null)
    }
  }

  async function handleVerifyCitizenWard() {
    if (!citizenWardTargetId || !citizenNewWardId) return
    setBusyId(citizenWardTargetId)
    setCitizenWardNotice(null)
    try {
      await verifyAdminCitizenWard({
        profileId: citizenWardTargetId,
        wardId: citizenNewWardId,
        note: citizenCorrectionNote,
      })
      setCitizenWardTargetId('')
      setCitizenNewWardId('')
      setCitizenCorrectionNote('')
      setCitizenWardNotice(
        'Citizen residential ward has been verified and locked against unauthorized changes.',
      )
      onChanged()
    } catch (error) {
      window.alert(getFriendlyAuthError(error))
    } finally {
      setBusyId(null)
    }
  }

  async function editDetails(profile: AdminProfile) {
    const fullName = window.prompt('Full name', profile.full_name ?? '')
    if (fullName === null) return
    const phone = window.prompt('Phone', profile.phone ?? '')
    if (phone === null) return
    const address = window.prompt('Address', profile.address ?? '')
    if (address === null || !window.confirm('Save these permitted profile details?'))
      return
    setBusyId(profile.id)
    try {
      await updateAdminProfileDetails({ profileId: profile.id, fullName, phone, address })
      onChanged()
    } catch (error) {
      window.alert(getFriendlyAuthError(error))
    } finally {
      setBusyId(null)
    }
  }

  const columns: DataTableColumn<AdminProfile>[] = [
    {
      key: 'person',
      header: 'User',
      cell: (row) => (
        <div>
          <p className="text-ink font-medium">{row.full_name ?? 'Unnamed account'}</p>
          <p className="text-muted text-xs">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role & Ward',
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={row.role.includes('admin') ? 'info' : 'neutral'}>
            {row.role.replace('_', ' ')}
          </StatusBadge>
          {row.role === 'citizen' && (
            <StatusBadge tone={row.ward_verified ? 'success' : 'warning'}>
              {row.ward_verified ? 'Ward verified' : 'Unverified ward'}
            </StatusBadge>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <StatusBadge tone={row.account_status === 'active' ? 'success' : 'warning'}>
          {row.account_status}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => (
        <div className="flex flex-wrap gap-2">
          {(row.role === 'citizen' || row.role === 'worker') && (
            <>
              <Button
                disabled={busyId === row.id}
                onClick={() => void editDetails(row)}
                size="sm"
                variant="secondary"
              >
                Edit
              </Button>
              {row.account_status === 'active' ? (
                <ConfirmButton
                  disabled={busyId === row.id}
                  label="Suspend"
                  onConfirm={() => void updateAccess(row, 'suspended')}
                />
              ) : (
                <ConfirmButton
                  disabled={busyId === row.id}
                  label="Activate"
                  onConfirm={() => void updateAccess(row, 'active')}
                />
              )}
            </>
          )}
          {isSuperAdmin && row.role !== 'admin' && (
            <>
              {row.role === 'citizen' && (
                <Button
                  disabled={busyId === row.id}
                  onClick={() => void changeRole(row, 'ward_admin')}
                  size="sm"
                  variant="secondary"
                >
                  Promote Ward Admin
                </Button>
              )}
              {row.role === 'ward_admin' && (
                <Button
                  disabled={busyId === row.id}
                  onClick={() => void changeRole(row, 'citizen')}
                  size="sm"
                  variant="ghost"
                >
                  Set Citizen
                </Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ]

  const wardAdminProfiles = rows.filter(
    (p) => p.role === 'ward_admin' || p.role === 'citizen',
  )
  const citizenProfiles = rows.filter((p) => p.role === 'citizen')

  return (
    <div className="grid gap-5">
      <CreateStaffAccountCard
        isSuperAdmin={isSuperAdmin}
        onCreated={onChanged}
        wards={wards}
      />

      <Card className="grid gap-4">
        <div>
          <p className="eyebrow">CITIZEN WARD VERIFICATION & CORRECTION</p>
          <h2 className="font-display text-ink mt-1 text-lg font-semibold">
            Verify or Correct Citizen Residential Ward
          </h2>
          <p className="text-muted mt-1 text-xs">
            Citizens cannot reassign themselves once verified. Use this administrative
            tool to verify or update a resident&apos;s ward inside your permitted scope.
          </p>
        </div>
        {citizenWardNotice && (
          <p
            className="border-neon/25 bg-neon/10 text-neon rounded-xl border px-3 py-2 text-xs"
            role="status"
          >
            {citizenWardNotice}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField
            label="Citizen account"
            onChange={(e) => setCitizenWardTargetId(e.currentTarget.value)}
            options={[
              { label: 'Select citizen from directory', value: '' },
              ...citizenProfiles.map((c) => ({
                label: `${c.full_name ?? c.email} · ${c.ward_verified ? 'Verified' : 'Pending'}`,
                value: c.id,
              })),
            ]}
            value={citizenWardTargetId}
          />
          <SelectField
            label="Verified residential ward"
            onChange={(e) => setCitizenNewWardId(e.currentTarget.value)}
            options={[
              { label: 'Select active ward', value: '' },
              ...(wards ?? [])
                .filter((w) => w.is_active)
                .map((w) => ({
                  label: `Ward ${w.ward_number} · ${w.ward_name}`,
                  value: w.id,
                })),
            ]}
            value={citizenNewWardId}
          />
          <TextField
            label="Verification / relocation note"
            maxLength={500}
            onChange={(e) => setCitizenCorrectionNote(e.currentTarget.value)}
            placeholder="e.g. Verified utility address"
            value={citizenCorrectionNote}
          />
          <div className="flex items-end">
            <Button
              disabled={
                !citizenWardTargetId ||
                !citizenNewWardId ||
                busyId === citizenWardTargetId
              }
              onClick={() => void handleVerifyCitizenWard()}
              type="button"
            >
              Verify &amp; Lock Ward
            </Button>
          </div>
        </div>
      </Card>

      {isSuperAdmin && (
        <Card className="grid gap-4">
          <div>
            <p className="eyebrow">SUPER ADMIN GOVERNANCE</p>
            <h2 className="font-display text-ink mt-1 text-lg font-semibold">
              Assign Ward Administrators to Wards
            </h2>
            <p className="text-muted mt-1 text-xs">
              Ward Admins can manage complaints, workers, schedules, and smart bins ONLY
              within their assigned wards.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField
              label="User account (Ward Admin or Citizen)"
              onChange={(e) => setWardAdminTargetId(e.currentTarget.value)}
              options={[
                { label: 'Select account from table below', value: '' },
                ...wardAdminProfiles.map((p) => ({
                  label: `${p.full_name ?? p.email} (${p.role})`,
                  value: p.id,
                })),
              ]}
              value={wardAdminTargetId}
            />
            <SelectField
              label="Assigned ward"
              onChange={(e) => setAssignWardId(e.currentTarget.value)}
              options={[
                { label: 'Select ward', value: '' },
                ...(wards ?? []).map((w) => ({
                  label: `Ward ${w.ward_number} · ${w.ward_name}`,
                  value: w.id,
                })),
              ]}
              value={assignWardId}
            />
            <div className="flex items-end">
              <Button
                disabled={!wardAdminTargetId || !assignWardId || busyId !== null}
                onClick={() => void handleAssignWardAdmin(true)}
              >
                Assign to ward
              </Button>
            </div>
          </div>

          {assignments && assignments.length > 0 && (
            <div className="border-line grid gap-2 border-t pt-4">
              <p className="text-muted text-xs font-semibold uppercase">
                Active Ward Admin Assignments
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {assignments.map((a) => (
                  <div
                    className="border-line bg-abyss flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    key={a.id}
                  >
                    <div>
                      <span className="text-ink font-semibold">{a.admin_name}</span>{' '}
                      <span className="text-muted">({a.admin_email})</span>
                      <span className="text-neon block">
                        Ward {a.ward_number} · {a.ward_name}
                      </span>
                    </div>
                    <Button
                      onClick={() =>
                        void handleAssignWardAdmin(false, a.profile_id, a.ward_id)
                      }
                      size="sm"
                      variant="ghost"
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      <Card>
        <div className="grid gap-4 sm:grid-cols-[1fr_14rem_auto]">
          <TextField
            label="Search users"
            onChange={(event) => {
              setSearch(event.currentTarget.value)
              setPage(0)
            }}
            placeholder="Name or email"
            type="search"
            value={search}
          />
          <SelectField
            label="Filter by role"
            onChange={(event) => {
              setRoleFilter(
                event.currentTarget.value as
                  'all' | 'citizen' | 'worker' | 'ward_admin' | 'super_admin',
              )
              setPage(0)
            }}
            options={[
              { label: 'All roles', value: 'all' },
              { label: 'Citizens', value: 'citizen' },
              { label: 'Workers', value: 'worker' },
              ...(isSuperAdmin
                ? [
                    { label: 'Ward Admins', value: 'ward_admin' },
                    { label: 'Super Admins', value: 'super_admin' },
                  ]
                : []),
            ]}
            value={roleFilter}
          />
          <p className="text-muted self-end text-sm">
            {state.data?.total ?? '—'} accounts
          </p>
        </div>
      </Card>
      {state.error ? (
        <ErrorState description={state.error} />
      ) : !state.data ? (
        <LoadingCard label="Loading user accounts…" />
      ) : rows.length ? (
        <TableCard
          caption="User accounts"
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.id}
          pagination={{
            page,
            total: state.data.total,
            onPrevious: () => setPage(Math.max(0, page - 1)),
            onNext: () => setPage(page + 1),
          }}
        />
      ) : (
        <EmptyState title="No users found" description="Try another search term." />
      )}
    </div>
  )
}

function CategoriesModule({
  categories,
  onChanged,
}: {
  categories: AdminCategory[] | null
  onChanged: () => void
}) {
  const [editing, setEditing] = useState<AdminCategory | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [active, setActive] = useState(true)
  const [error, setError] = useState<string | null>(null)
  function edit(category: AdminCategory) {
    setEditing(category)
    setName(category.name)
    setDescription(category.description ?? '')
    setActive(category.active)
  }
  async function save() {
    setError(null)
    try {
      await saveAdminCategory({ id: editing?.id, name, description, active })
      setEditing(null)
      setName('')
      setDescription('')
      setActive(true)
      onChanged()
    } catch (e) {
      setError(getFriendlyAuthError(e))
    }
  }
  const columns: DataTableColumn<AdminCategory>[] = [
    { key: 'name', header: 'Category', cell: (row) => row.name },
    { key: 'description', header: 'Description', cell: (row) => row.description ?? '—' },
    {
      key: 'active',
      header: 'Status',
      cell: (row) => (
        <StatusBadge tone={row.active ? 'success' : 'warning'}>
          {row.active ? 'active' : 'inactive'}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => (
        <Button onClick={() => edit(row)} size="sm" variant="secondary">
          Edit
        </Button>
      ),
    },
  ]
  return (
    <div className="grid gap-5">
      <Card>
        <h2 className="font-display text-ink text-lg font-semibold">
          {editing ? 'Edit category' : 'Add waste category'}
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <TextField
            label="Name"
            onChange={(e) => setName(e.currentTarget.value)}
            value={name}
          />
          <TextField
            label="Description"
            onChange={(e) => setDescription(e.currentTarget.value)}
            value={description}
          />
          <SelectField
            label="Status"
            onChange={(e) => setActive(e.currentTarget.value === 'active')}
            options={[
              { label: 'Active', value: 'active' },
              { label: 'Inactive', value: 'inactive' },
            ]}
            value={active ? 'active' : 'inactive'}
          />
        </div>
        {error && <p className="text-danger mt-3 text-sm">{error}</p>}
        <div className="mt-4 flex gap-2">
          <Button onClick={() => void save()}>
            {editing ? 'Save category' : 'Add category'}
          </Button>
          {editing && (
            <Button onClick={() => setEditing(null)} variant="ghost">
              Cancel
            </Button>
          )}
        </div>
      </Card>
      {categories?.length ? (
        <TableCard
          caption="Waste categories"
          columns={columns}
          rows={categories}
          getRowKey={(row) => row.id}
        />
      ) : (
        <EmptyState
          title="No categories configured"
          description="Add a category before citizens submit complaints."
        />
      )}
    </div>
  )
}

function CollectionModule({
  wards,
  categories,
  schedules,
  workers,
  onChanged,
}: {
  wards: AdminWard[] | null
  categories: AdminCategory[] | null
  schedules: AdminSchedule[] | null
  workers: AdminWorker[] | null
  onChanged: () => void
}) {
  const [wardId, setWardId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [assignedWorkerId, setAssignedWorkerId] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('08:00')
  const [vehicleNumber, setVehicleNumber] = useState('')
  const [routeNotes, setRouteNotes] = useState('')
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null)
  const [scheduleStatus, setScheduleStatus] = useState<
    'scheduled' | 'completed' | 'cancelled'
  >('scheduled')
  const [collectionArea, setCollectionArea] = useState('')
  const [deadline, setDeadline] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [scheduleView, setScheduleView] = useState<'calendar' | 'daily'>('calendar')
  const [selectedDate, setSelectedDate] = useState('')
  const [busyRowId, setBusyRowId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const activeWorkersForSelectedWard = useMemo(
    () =>
      (workers ?? []).filter(
        (w) => w.profile.account_status === 'active' && (!wardId || w.ward_id === wardId),
      ),
    [wardId, workers],
  )

  async function save() {
    setError(null)
    try {
      await saveAdminSchedule({
        scheduleId: editingScheduleId ?? undefined,
        status: scheduleStatus,
        wardId,
        categoryId,
        date,
        time,
        assignedWorkerId: assignedWorkerId || null,
        vehicleNumber,
        routeNotes,
        collectionArea,
        deadline: deadline ? new Date(deadline).toISOString() : null,
        latitude: latitude ? Number(latitude) : null,
        longitude: longitude ? Number(longitude) : null,
      })
      setWardId('')
      setCategoryId('')
      setAssignedWorkerId('')
      setDate('')
      setVehicleNumber('')
      setRouteNotes('')
      setCollectionArea('')
      setDeadline('')
      setLatitude('')
      setLongitude('')
      setEditingScheduleId(null)
      setScheduleStatus('scheduled')
      onChanged()
    } catch (e) {
      setError(getFriendlyAuthError(e))
    }
  }

  async function updateScheduleRow(input: {
    scheduleId: string
    status: 'scheduled' | 'completed' | 'cancelled'
    assignedWorkerId: string | null
    clearWorker?: boolean
  }) {
    setBusyRowId(input.scheduleId)
    setError(null)
    try {
      await updateAdminSchedule(input)
      onChanged()
    } catch (e) {
      setError(getFriendlyAuthError(e))
    } finally {
      setBusyRowId(null)
    }
  }

  const wardNames = new Map(
    (wards ?? []).map((ward) => [ward.id, `${ward.ward_number} · ${ward.ward_name}`]),
  )
  const categoryNames = new Map(
    (categories ?? []).map((category) => [category.id, category.name]),
  )
  const visibleSchedules = useMemo(
    () =>
      (schedules ?? []).filter(
        (row) =>
          scheduleView !== 'daily' ||
          !selectedDate ||
          row.scheduled_date === selectedDate,
      ),
    [scheduleView, schedules, selectedDate],
  )
  const columns: DataTableColumn<AdminSchedule>[] = [
    { key: 'date', header: 'Date', cell: (row) => row.scheduled_date },
    { key: 'time', header: 'Time', cell: (row) => row.scheduled_time },
    {
      key: 'ward',
      header: 'Ward',
      cell: (row) => wardNames.get(row.ward_id) ?? 'Unavailable',
    },
    {
      key: 'category',
      header: 'Category',
      cell: (row) => categoryNames.get(row.category_id) ?? 'Unavailable',
    },
    {
      key: 'worker',
      header: 'Assigned worker',
      cell: (row) => {
        const wardWorkers = (workers ?? []).filter(
          (w) => w.profile.account_status === 'active' && w.ward_id === row.ward_id,
        )
        return (
          <select
            aria-label={`Worker for schedule ${row.scheduled_date} ${row.scheduled_time}`}
            className="border-line bg-abyss text-ink rounded-lg border px-2 py-1 text-xs"
            disabled={busyRowId === row.id}
            onChange={(e) => {
              const nextWorker = e.currentTarget.value
              void updateScheduleRow({
                scheduleId: row.id,
                status: row.schedule_status,
                assignedWorkerId: nextWorker || null,
                clearWorker: !nextWorker,
              })
            }}
            value={row.assigned_worker_id ?? ''}
          >
            <option value="">Unassigned</option>
            {wardWorkers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.profile.full_name ?? w.employee_number} ({w.employee_number})
              </option>
            ))}
          </select>
        )
      },
    },
    {
      key: 'vehicle',
      header: 'Vehicle / Route',
      cell: (row) => row.vehicle_number ?? row.route_notes ?? '—',
    },
    {
      key: 'area',
      header: 'Area / deadline',
      cell: (row) => (
        <span className="text-xs">
          {row.collection_area ?? '—'}
          {row.task_deadline && (
            <>
              <br />
              Due {new Date(row.task_deadline).toLocaleString()}
            </>
          )}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <select
          aria-label={`Status for schedule ${row.scheduled_date} ${row.scheduled_time}`}
          className="border-line bg-abyss text-ink rounded-lg border px-2 py-1 text-xs"
          disabled={busyRowId === row.id}
          onChange={(e) =>
            void updateScheduleRow({
              scheduleId: row.id,
              status: e.currentTarget.value as 'scheduled' | 'completed' | 'cancelled',
              assignedWorkerId: row.assigned_worker_id,
            })
          }
          value={row.schedule_status}
        >
          <option value="scheduled">scheduled</option>
          <option value="completed">completed</option>
          <option value="cancelled">cancelled</option>
        </select>
      ),
    },
    {
      key: 'edit',
      header: 'Edit',
      cell: (row) => (
        <Button
          onClick={() => {
            setEditingScheduleId(row.id)
            setScheduleStatus(row.schedule_status)
            setWardId(row.ward_id)
            setCategoryId(row.category_id)
            setDate(row.scheduled_date)
            setTime(row.scheduled_time.slice(0, 5))
            setAssignedWorkerId(row.assigned_worker_id ?? '')
            setVehicleNumber(row.vehicle_number ?? '')
            setRouteNotes(row.route_notes ?? '')
            setCollectionArea(row.collection_area ?? '')
            setDeadline(row.task_deadline?.slice(0, 16) ?? '')
            setLatitude(row.latitude?.toString() ?? '')
            setLongitude(row.longitude?.toString() ?? '')
          }}
          size="sm"
          variant="ghost"
        >
          Edit
        </Button>
      ),
    },
  ]
  return (
    <div className="grid gap-5">
      <Card>
        <h2 className="font-display text-ink text-lg font-semibold">
          {editingScheduleId
            ? 'Edit collection schedule'
            : 'Create & assign collection schedule'}
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SelectField
            label="Ward"
            onChange={(e) => {
              setWardId(e.currentTarget.value)
              setAssignedWorkerId('')
            }}
            options={[
              { label: 'Choose ward', value: '' },
              ...(wards ?? []).map((ward) => ({
                label: `${ward.ward_number} · ${ward.ward_name}`,
                value: ward.id,
              })),
            ]}
            value={wardId}
          />
          <SelectField
            label="Category"
            onChange={(e) => setCategoryId(e.currentTarget.value)}
            options={[
              { label: 'Choose category', value: '' },
              ...(categories ?? []).map((category) => ({
                label: category.name,
                value: category.id,
              })),
            ]}
            value={categoryId}
          />
          <SelectField
            label="Assign local worker (optional)"
            onChange={(e) => setAssignedWorkerId(e.currentTarget.value)}
            options={[
              {
                label: wardId
                  ? activeWorkersForSelectedWard.length
                    ? 'Select ward worker'
                    : 'No active workers in ward'
                  : 'Select ward first',
                value: '',
              },
              ...activeWorkersForSelectedWard.map((worker) => ({
                label: `${worker.profile.full_name ?? worker.employee_number} (${worker.employee_number})`,
                value: worker.id,
              })),
            ]}
            value={assignedWorkerId}
          />
          <TextField
            label="Date"
            onChange={(e) => setDate(e.currentTarget.value)}
            type="date"
            value={date}
          />
          <TextField
            label="Time"
            onChange={(e) => setTime(e.currentTarget.value)}
            type="time"
            value={time}
          />
          <TextField
            label="Vehicle number (optional)"
            onChange={(e) => setVehicleNumber(e.currentTarget.value)}
            placeholder="e.g. KA-01-G-1204"
            value={vehicleNumber}
          />
          <div className="sm:col-span-2 lg:col-span-3">
            <TextField
              label="Route notes (optional)"
              onChange={(e) => setRouteNotes(e.currentTarget.value)}
              placeholder="Main streets & market lane"
              value={routeNotes}
            />
          </div>
          <TextField
            label="Collection area"
            onChange={(e) => setCollectionArea(e.currentTarget.value)}
            placeholder="Market lane / sector"
            value={collectionArea}
          />
          <TextField
            label="Task deadline"
            onChange={(e) => setDeadline(e.currentTarget.value)}
            type="datetime-local"
            value={deadline}
          />
          <TextField
            label="Mapped latitude (optional)"
            onChange={(e) => setLatitude(e.currentTarget.value)}
            inputMode="decimal"
            value={latitude}
          />
          <TextField
            label="Mapped longitude (optional)"
            onChange={(e) => setLongitude(e.currentTarget.value)}
            inputMode="decimal"
            value={longitude}
          />
        </div>
        {error && <p className="text-danger mt-3 text-sm">{error}</p>}
        <Button
          className="mt-4"
          disabled={!wardId || !categoryId || !date}
          onClick={() => void save()}
        >
          {editingScheduleId ? 'Save schedule changes' : 'Create schedule'}
        </Button>
      </Card>
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">ROUTE PLANNING FRAMEWORK</p>
            <h2 className="font-display text-ink mt-1 text-lg font-semibold">
              Calendar & daily task view
            </h2>
            <p className="text-muted mt-1 text-xs">
              Mapped anchors link to external navigation. No optimal route is claimed
              without a routing engine.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => setScheduleView('calendar')}
              variant={scheduleView === 'calendar' ? 'primary' : 'secondary'}
            >
              Calendar view
            </Button>
            <Button
              onClick={() => setScheduleView('daily')}
              variant={scheduleView === 'daily' ? 'primary' : 'secondary'}
            >
              Daily task view
            </Button>
            {scheduleView === 'daily' && (
              <TextField
                label="Date"
                onChange={(e) => setSelectedDate(e.currentTarget.value)}
                type="date"
                value={selectedDate}
              />
            )}
          </div>
        </div>
        {scheduleView === 'calendar' && (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {[...new Set((schedules ?? []).map((row) => row.scheduled_date))]
              .sort()
              .map((date) => (
                <button
                  className="border-line bg-abyss rounded-xl border p-3 text-left"
                  key={date}
                  onClick={() => {
                    setSelectedDate(date)
                    setScheduleView('daily')
                  }}
                  type="button"
                >
                  <span className="text-neon text-xs font-semibold">{date}</span>
                  <span className="text-muted mt-1 block text-xs">
                    {
                      (schedules ?? []).filter((row) => row.scheduled_date === date)
                        .length
                    }{' '}
                    schedules
                  </span>
                </button>
              ))}
          </div>
        )}
      </Card>
      {schedules?.length ? (
        <TableCard
          caption="Collection schedules"
          columns={columns}
          rows={visibleSchedules}
          getRowKey={(row) => row.id}
        />
      ) : (
        <EmptyState
          title="No schedules"
          description="Create a schedule for an assigned ward and category."
        />
      )}
    </div>
  )
}

function ActivityModule({ logs }: { logs: AdminActivityLog[] | null }) {
  const columns: DataTableColumn<AdminActivityLog>[] = [
    {
      key: 'date',
      header: 'Timestamp',
      cell: (row) => new Date(row.created_at).toLocaleString(),
    },
    { key: 'action', header: 'Action', cell: (row) => row.action },
    {
      key: 'entity',
      header: 'Entity',
      cell: (row) => `${row.entity_type} · ${row.entity_id.slice(0, 8)}`,
    },
    {
      key: 'actor',
      header: 'Actor',
      cell: (row) => row.actor_id?.slice(0, 8) ?? 'System',
    },
  ]
  return logs?.length ? (
    <TableCard
      caption="Administrative activity log"
      columns={columns}
      rows={logs}
      getRowKey={(row) => row.id}
    />
  ) : (
    <EmptyState
      title="No activity records"
      description="Administrative workflow actions will appear here."
    />
  )
}

function SettingsEditor({
  settings,
  onChanged,
}: {
  settings: Array<{ key: string; value: string; description: string | null }>
  onChanged: () => void
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(settings.map((setting) => [setting.key, setting.value])),
  )
  async function save(key: string) {
    try {
      await saveAdminSetting(key, values[key] ?? '')
      onChanged()
    } catch (e) {
      window.alert(getFriendlyAuthError(e))
    }
  }
  return (
    <div className="grid gap-4">
      {settings.map((setting) => (
        <Card
          className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
          key={setting.key}
        >
          <div>
            <p className="text-ink font-medium">{setting.key.replaceAll('_', ' ')}</p>
            <p className="text-muted mt-1 text-xs">{setting.description}</p>
          </div>
          <div className="flex gap-2">
            <TextField
              aria-label={setting.key}
              label="Value"
              onChange={(e) =>
                setValues((current) => ({
                  ...current,
                  [setting.key]: e.currentTarget.value,
                }))
              }
              value={values[setting.key] ?? ''}
            />
            <Button onClick={() => void save(setting.key)} size="sm">
              Save
            </Button>
          </div>
        </Card>
      ))}
    </div>
  )
}

function SettingsModule({
  revision,
  onChanged,
}: {
  revision: number
  onChanged: () => void
}) {
  const state = useAdminData(listAdminSettings, revision)
  if (state.error) return <ErrorState description={state.error} />
  if (!state.data) return <LoadingCard label="Loading system settings…" />
  return <SettingsEditor key={revision} onChanged={onChanged} settings={state.data} />
}

function LoadingCard({ label }: { label: string }) {
  return (
    <Card aria-busy="true">
      <p className="text-muted py-8 text-center text-sm" role="status">
        {label}
      </p>
    </Card>
  )
}

function TableCard<T>({
  caption,
  columns,
  rows,
  getRowKey,
  pagination,
}: {
  caption: string
  columns: DataTableColumn<T>[]
  rows: T[]
  getRowKey: (row: T) => string
  pagination?: { page: number; total: number; onPrevious: () => void; onNext: () => void }
}) {
  return (
    <Card className="overflow-hidden p-0">
      <DataTable caption={caption} columns={columns} getRowKey={getRowKey} rows={rows} />
      {pagination && (
        <div className="flex justify-end gap-2 px-5 py-4">
          <Button
            disabled={pagination.page === 0}
            onClick={pagination.onPrevious}
            size="sm"
            variant="secondary"
          >
            Previous
          </Button>
          <Button
            disabled={(pagination.page + 1) * 20 >= pagination.total}
            onClick={pagination.onNext}
            size="sm"
            variant="secondary"
          >
            Next
          </Button>
        </div>
      )}
    </Card>
  )
}

export function AdminControlPanel() {
  const { profile } = useAuth()
  const isSuperAdmin = isSuperAdminRole(profile?.role)
  const assignedWardIds = useMemo(
    () => (isSuperAdmin ? undefined : (profile?.assigned_ward_ids ?? [])),
    [isSuperAdmin, profile?.assigned_ward_ids],
  )

  const [section, setSection] = useState<Section>('overview')
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision((value) => value + 1)

  const statsLoader = useCallback(() => getAdminStats(assignedWardIds), [assignedWardIds])
  const wardsLoader = useCallback(
    () => listAdminWards(assignedWardIds),
    [assignedWardIds],
  )
  const wardAdminsLoader = useCallback(
    () => (isSuperAdmin ? listWardAdminAssignments() : Promise.resolve([])),
    [isSuperAdmin],
  )

  const stats = useAdminData(statsLoader, revision)
  const workers = useAdminData(listAdminWorkers, revision)
  const wards = useAdminData(wardsLoader, revision)
  const categories = useAdminData(listAdminCategories, revision)
  const schedules = useAdminData(listAdminSchedules, revision)
  const logs = useAdminData(listAdminActivityLogs, revision)
  const wardAdmins = useAdminData(wardAdminsLoader, revision)
  const cleanliness = useAdminData(listWardCleanlinessRanking, revision)

  const visibleSections = useMemo(
    () => allSections.filter((item) => isSuperAdmin || !item.superAdminOnly),
    [isSuperAdmin],
  )

  const visibleRanking = useMemo(() => {
    const rows: WardCleanlinessRank[] = cleanliness.data ?? []
    if (isSuperAdmin) return rows
    const allowed = new Set(assignedWardIds ?? [])
    return rows.filter((r) => allowed.has(r.ward_id))
  }, [assignedWardIds, cleanliness.data, isSuperAdmin])

  const title = visibleSections.find((item) => item.id === section)?.label ?? 'Overview'

  const content = useMemo(() => {
    if (!isSuperAdmin && section === 'overview') {
      return (
        <WardAdminDashboard onOpenSection={(nextSection) => setSection(nextSection)} />
      )
    }
    switch (section) {
      case 'live_map':
        return (
          <AdminLiveMapAndRoutes
            initialMode="map"
            isSuperAdmin={isSuperAdmin}
            wards={wards.data}
          />
        )
      case 'smart_bins':
        return <AdminSmartBinsModule onChanged={refresh} wards={wards.data} />
      case 'complaints':
        return <AdminComplaintManagement />
      case 'analytics':
        return (
          <AdminAnalytics
            categories={categories.data}
            wards={wards.data}
            workers={workers.data}
          />
        )
      case 'users':
        return (
          <UsersModule
            assignments={wardAdmins.data}
            isSuperAdmin={isSuperAdmin}
            onChanged={refresh}
            revision={revision}
            wards={wards.data}
          />
        )
      case 'workers':
        return (
          <WorkerManagementModule
            isSuperAdmin={isSuperAdmin}
            onChanged={refresh}
            onOpenAnalytics={() => setSection('analytics')}
            onOpenComplaints={() => setSection('complaints')}
            state={workers}
            wards={wards.data}
          />
        )
      case 'wards':
        return (
          <WardManagementModule
            isSuperAdmin={isSuperAdmin}
            onChanged={refresh}
            onOpenAnalytics={() => setSection('analytics')}
            wardAdminAssignments={wardAdmins.data}
            wards={wards.data}
            workers={workers.data}
          />
        )
      case 'categories':
        return <CategoriesModule categories={categories.data} onChanged={refresh} />
      case 'collection':
        return (
          <CollectionModule
            categories={categories.data}
            onChanged={refresh}
            schedules={schedules.data}
            wards={wards.data}
            workers={workers.data}
          />
        )
      case 'activity':
        return <ActivityModule logs={logs.data} />
      case 'settings':
        return <SettingsModule onChanged={refresh} revision={revision} />
      default:
        if (isSuperAdmin) return <SuperAdminDashboard />
        return stats.error ? (
          <ErrorState description={stats.error} />
        ) : !stats.data ? (
          <LoadingCard label="Loading operations overview…" />
        ) : (
          <div className="grid gap-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label={isSuperAdmin ? 'Total wards' : 'Assigned wards'}
                tone="text-neon"
                value={stats.data.wards}
              />
              <StatCard label="Citizens (in scope)" value={stats.data.citizens} />
              <StatCard label="Workers (in scope)" value={stats.data.workers} />
              <StatCard label="Total complaints" value={stats.data.complaints} />
              <StatCard
                label="Pending complaints"
                tone="text-warning"
                value={stats.data.pendingComplaints}
              />
              <StatCard
                label="Resolved complaints"
                tone="text-neon"
                value={stats.data.resolvedComplaints}
              />
              <StatCard label="Active field tasks" value={stats.data.activeTasks} />
              <StatCard
                label="Collected waste"
                value={`${stats.data.collectedQuantities.kg} kg · ${stats.data.collectedQuantities.tonne} t`}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setSection('live_map')}>Open Live GPS Map</Button>
              <Button onClick={() => setSection('complaints')} variant="secondary">
                Review Complaint Queue
              </Button>
              <Button onClick={() => setSection('analytics')} variant="secondary">
                Analytics & PDF/CSV Reports
              </Button>
            </div>

            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-ink text-lg font-semibold">
                  {isSuperAdmin
                    ? 'City-Wide Ward Cleanliness Ranking'
                    : 'Assigned Ward Performance'}
                </h2>
                <StatusBadge tone="info">Live PostgreSQL calculation</StatusBadge>
              </div>
              {visibleRanking.length === 0 ? (
                <p className="text-muted mt-3 text-sm">
                  No wards configured or assigned in your scope yet.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[38rem] text-left text-sm">
                    <thead className="text-muted border-line border-b text-xs uppercase">
                      <tr>
                        <th className="px-3 py-2.5">Ward</th>
                        <th className="px-3 py-2.5">Complaints</th>
                        <th className="px-3 py-2.5">Resolved</th>
                        <th className="px-3 py-2.5">Pending</th>
                        <th className="px-3 py-2.5">Collected</th>
                        <th className="px-3 py-2.5">Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRanking.map((r) => (
                        <tr className="border-line border-b" key={r.ward_id}>
                          <td className="text-ink px-3 py-2.5 font-medium">
                            Ward {r.ward_number} · {r.ward_name}
                          </td>
                          <td className="px-3 py-2.5">{r.total_complaints}</td>
                          <td className="px-3 py-2.5">{r.resolved_complaints}</td>
                          <td className="px-3 py-2.5">{r.pending_complaints}</td>
                          <td className="px-3 py-2.5">{r.collected_kg} kg</td>
                          <td className="px-3 py-2.5">
                            {r.cleanliness_score !== null
                              ? `${r.cleanliness_score} / 100`
                              : 'Awaiting data'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )
    }
  }, [
    categories.data,
    isSuperAdmin,
    logs.data,
    revision,
    schedules.data,
    section,
    stats.data,
    stats.error,
    visibleRanking,
    wardAdmins.data,
    wards.data,
    workers,
  ])

  return (
    <div className="grid gap-7">
      <PageHeader
        description={
          isSuperAdmin
            ? 'Super Admin Command Center: manage all municipal wards, assign Ward Admins, inspect live GPS & routes, and audit analytics.'
            : 'Ward Admin Workspace: manage complaints, workers, schedules, and smart bins strictly within your assigned wards.'
        }
        eyebrow={isSuperAdmin ? 'SUPER ADMIN PORTAL' : 'WARD ADMIN PORTAL'}
        title={title}
      />

      {!isSuperAdmin && assignedWardIds?.length === 0 && (
        <Card className="border-warning/40 bg-warning/10 p-4 text-sm">
          <p className="text-warning font-semibold">No wards assigned yet</p>
          <p className="text-mist mt-1 text-xs leading-5">
            Your account has the Ward Admin role, but no wards have been assigned to you
            in <code>ward_admins</code> yet. Ask a Super Admin to assign your ward(s).
          </p>
        </Card>
      )}

      <div className="border-line bg-panel flex gap-1.5 overflow-x-auto rounded-2xl border p-2">
        {visibleSections.map((item) => (
          <button
            className={`shrink-0 rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
              section === item.id
                ? 'bg-neon text-void shadow-sm'
                : 'text-mist hover:bg-panel-soft hover:text-ink'
            }`}
            key={item.id}
            onClick={() => setSection(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>
      {content}
    </div>
  )
}

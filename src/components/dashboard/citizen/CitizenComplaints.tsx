import { useCallback, useEffect, useMemo, useState } from 'react'
import { z } from 'zod'
import {
  complaintStatuses,
  getActiveWasteCategories,
  listCitizenComplaints,
  subscribeToAuthorizedTable,
  type ComplaintRecord,
  type ComplaintStatus,
  type WasteCategory,
} from '../../../services/citizenService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { DataTable, type DataTableColumn } from '../../ui/DataTable.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { ComplaintLocationMap } from '../../maps/LocationMaps.tsx'
import {
  formatComplaintStatus,
  formatDashboardDate,
  getComplaintStatusTone,
} from './citizenUi.ts'

const pageSize = 25
const statusFilterSchema = z.enum(['all', ...complaintStatuses])
const priorityFilterSchema = z.enum(['all', 'low', 'normal', 'high', 'urgent'])

interface CitizenComplaintsProps {
  userId: string
  onOpenComplaint: (complaintId: string) => void
}

interface ComplaintPageState {
  key: string
  complaints: ComplaintRecord[]
  total: number
  error: string | null
}

export function CitizenComplaints({ userId, onOpenComplaint }: CitizenComplaintsProps) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [status, setStatus] = useState<ComplaintStatus | 'all'>('all')
  const [categoryId, setCategoryId] = useState('')
  const [priority, setPriority] = useState<'all' | 'low' | 'normal' | 'high' | 'urgent'>(
    'all',
  )
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [pageState, setPageState] = useState<ComplaintPageState | null>(null)
  const [categories, setCategories] = useState<WasteCategory[]>([])
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const [categoryRevision, setCategoryRevision] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [reloadVersion, setReloadVersion] = useState(0)
  const queryKey = JSON.stringify([
    userId,
    debouncedSearch,
    status,
    categoryId,
    priority,
    dateFrom,
    dateTo,
    reloadVersion,
  ])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let active = true
    void getActiveWasteCategories()
      .then((items) => {
        if (active) setCategories(items)
      })
      .catch((error: unknown) => {
        if (active) setCategoryError(getFriendlyAuthError(error))
      })
    return () => {
      active = false
    }
  }, [categoryRevision])

  useEffect(() => {
    let active = true
    void listCitizenComplaints(userId, {
      search: debouncedSearch,
      status,
      categoryId,
      priority,
      dateFrom,
      dateTo,
      offset: 0,
      limit: pageSize,
    })
      .then((result) => {
        if (active) {
          setPageState({
            key: queryKey,
            complaints: result.complaints,
            total: result.total,
            error: null,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setPageState({
            key: queryKey,
            complaints: [],
            total: 0,
            error: getFriendlyAuthError(error),
          })
        }
      })
    return () => {
      active = false
    }
  }, [categoryId, dateFrom, dateTo, debouncedSearch, priority, queryKey, status, userId])

  useEffect(
    () =>
      subscribeToAuthorizedTable(
        `citizen-complaints:${userId}`,
        'complaints',
        () => setReloadVersion((version) => version + 1),
        `citizen_id=eq.${userId}`,
      ),
    [userId],
  )

  const currentPage = pageState?.key === queryKey ? pageState : null
  const loading = currentPage === null
  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  )

  const columns = useMemo<DataTableColumn<ComplaintRecord>[]>(
    () => [
      {
        key: 'id',
        header: 'Complaint ID',
        cell: (complaint) => (
          <button
            className="text-neon hover:text-ink text-left text-xs font-semibold"
            onClick={() => onOpenComplaint(complaint.id)}
            type="button"
          >
            {complaint.complaint_number}
          </button>
        ),
      },
      {
        key: 'title',
        header: 'Title',
        cell: (complaint) => (
          <button
            className="hover:text-neon text-ink max-w-56 truncate text-left font-medium"
            onClick={() => onOpenComplaint(complaint.id)}
            type="button"
          >
            {complaint.title}
          </button>
        ),
      },
      {
        key: 'category',
        header: 'Category',
        cell: (complaint) =>
          categoryNames.get(complaint.category_id) ?? 'Unavailable category',
      },
      {
        key: 'priority',
        header: 'Priority',
        cell: (complaint) => <span className="capitalize">{complaint.priority}</span>,
      },
      {
        key: 'date',
        header: 'Date',
        cell: (complaint) => formatDashboardDate(complaint.created_at),
      },
      {
        key: 'location',
        header: 'Location',
        cell: (complaint) => complaint.address ?? 'Not provided',
      },
      {
        key: 'status',
        header: 'Status',
        cell: (complaint) => (
          <StatusBadge tone={getComplaintStatusTone(complaint.status)}>
            {formatComplaintStatus(complaint.status)}
          </StatusBadge>
        ),
      },
    ],
    [categoryNames, onOpenComplaint],
  )

  const loadMore = useCallback(async () => {
    if (
      !currentPage ||
      loadingMore ||
      currentPage.complaints.length >= currentPage.total
    ) {
      return
    }
    setLoadingMore(true)
    try {
      const result = await listCitizenComplaints(userId, {
        search: debouncedSearch,
        status,
        categoryId,
        priority,
        dateFrom,
        dateTo,
        offset: currentPage.complaints.length,
        limit: pageSize,
      })
      setPageState({
        ...currentPage,
        complaints: [...currentPage.complaints, ...result.complaints],
        total: result.total,
      })
    } catch (error) {
      setPageState({ ...currentPage, error: getFriendlyAuthError(error) })
    } finally {
      setLoadingMore(false)
    }
  }, [
    categoryId,
    currentPage,
    dateFrom,
    dateTo,
    debouncedSearch,
    loadingMore,
    priority,
    status,
    userId,
  ])

  const retry = useCallback(() => setReloadVersion((version) => version + 1), [])

  return (
    <div className="grid gap-5">
      <Card className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <TextField
            autoComplete="off"
            label="Search complaints"
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search ID, title, or location"
            type="search"
            value={search}
          />
          <SelectField
            label="Status"
            onChange={(event) =>
              setStatus(statusFilterSchema.parse(event.currentTarget.value))
            }
            options={[
              { label: 'All statuses', value: 'all' },
              ...complaintStatuses.map((value) => ({
                label: formatComplaintStatus(value),
                value,
              })),
            ]}
            value={status}
          />
          <SelectField
            label="Category"
            onChange={(event) => setCategoryId(event.currentTarget.value)}
            options={[
              { label: 'All categories', value: '' },
              ...categories.map((cat) => ({ label: cat.name, value: cat.id })),
            ]}
            value={categoryId}
          />
          <SelectField
            label="Priority"
            onChange={(event) =>
              setPriority(priorityFilterSchema.parse(event.currentTarget.value))
            }
            options={[
              { label: 'All priorities', value: 'all' },
              { label: 'Low', value: 'low' },
              { label: 'Normal', value: 'normal' },
              { label: 'High', value: 'high' },
              { label: 'Urgent', value: 'urgent' },
            ]}
            value={priority}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextField
              label="From"
              onChange={(event) => setDateFrom(event.currentTarget.value)}
              type="date"
              value={dateFrom}
            />
            <TextField
              label="To"
              onChange={(event) => setDateTo(event.currentTarget.value)}
              type="date"
              value={dateTo}
            />
          </div>
        </div>
        {(search ||
          status !== 'all' ||
          categoryId ||
          priority !== 'all' ||
          dateFrom ||
          dateTo) && (
          <div className="flex justify-end">
            <Button
              onClick={() => {
                setSearch('')
                setStatus('all')
                setCategoryId('')
                setPriority('all')
                setDateFrom('')
                setDateTo('')
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Clear complaint filters
            </Button>
          </div>
        )}
      </Card>

      {categoryError && (
        <ErrorState
          description={categoryError}
          onRetry={() => {
            setCategoryError(null)
            setCategoryRevision((version) => version + 1)
          }}
        />
      )}
      {!loading &&
        currentPage &&
        currentPage.complaints.some(
          (complaint) => complaint.latitude !== null && complaint.longitude !== null,
        ) && (
          <Card>
            <h2 className="font-display text-ink text-lg font-semibold">
              My complaint locations
            </h2>
            <p className="text-muted mt-1 text-sm">
              Only your permitted complaint coordinates are shown.
            </p>
            <div className="mt-4">
              <ComplaintLocationMap
                points={currentPage.complaints.flatMap((complaint) =>
                  complaint.latitude !== null && complaint.longitude !== null
                    ? [
                        {
                          id: complaint.id,
                          latitude: complaint.latitude,
                          longitude: complaint.longitude,
                          title: complaint.complaint_number,
                          description: complaint.address ?? undefined,
                          status: complaint.status,
                          tone: 'citizen' as const,
                        },
                      ]
                    : [],
                )}
              />
            </div>
          </Card>
        )}
      {loading ? (
        <Card aria-busy="true">
          <p className="text-mist py-12 text-center text-sm" role="status">
            Loading your complaints…
          </p>
        </Card>
      ) : currentPage.error ? (
        <ErrorState description={currentPage.error} onRetry={retry} />
      ) : currentPage.complaints.length === 0 ? (
        <EmptyState
          description={
            search || status !== 'all'
              ? 'Try another search term or status filter.'
              : 'Waste reports you submit will appear here.'
          }
          title={
            search || status !== 'all' ? 'No matching complaints' : 'No complaints yet'
          }
        />
      ) : (
        <Card className="p-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
            <p className="text-mist text-sm">
              Showing{' '}
              <span className="text-ink font-semibold">
                {currentPage.complaints.length}
              </span>{' '}
              of <span className="text-ink font-semibold">{currentPage.total}</span>
            </p>
            {currentPage.total > currentPage.complaints.length && (
              <Button
                loading={loadingMore}
                onClick={() => void loadMore()}
                size="sm"
                variant="secondary"
              >
                Load more
              </Button>
            )}
          </div>
          <DataTable
            caption="Your complaints"
            columns={columns}
            emptyMessage="No complaints match your filters."
            getRowKey={(complaint) => complaint.id}
            rows={currentPage.complaints}
          />
        </Card>
      )}
    </div>
  )
}

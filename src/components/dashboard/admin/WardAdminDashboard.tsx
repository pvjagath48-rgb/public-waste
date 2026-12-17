import { useEffect, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import {
  getWardAdminDashboard,
  type WardAdminDashboard as DashboardData,
} from '../../../services/wardAdminDashboardService.ts'
import { ComplaintLocationMap, type MapPoint } from '../../maps/LocationMaps.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { StatCard } from '../shared/StatCard.tsx'

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function daysAgo(days: number): string {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

function kg(value: number): string {
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg`
}

export function WardAdminDashboard({
  onOpenSection,
}: {
  onOpenSection: (
    section: 'complaints' | 'workers' | 'collection' | 'live_map' | 'analytics',
  ) => void
}) {
  const [fromDate, setFromDate] = useState(daysAgo(29))
  const [toDate, setToDate] = useState(today())
  const [revision, setRevision] = useState(0)
  const [loadedKey, setLoadedKey] = useState('')
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getWardAdminDashboard(fromDate, toDate)
      .then((result) => {
        if (active) {
          setData(result)
          setError(null)
          setLoadedKey(`${fromDate}:${toDate}`)
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(getFriendlyAuthError(requestError))
          setLoadedKey(`${fromDate}:${toDate}`)
        }
      })
    return () => {
      active = false
    }
  }, [fromDate, revision, toDate])

  const loading = loadedKey !== `${fromDate}:${toDate}`
  const summary = data?.summary
  const progress =
    summary && summary.assigned_tasks + summary.completed_tasks > 0
      ? Math.round(
          (summary.completed_tasks / (summary.assigned_tasks + summary.completed_tasks)) *
            100,
        )
      : 0
  const mapPoints = useMemo<MapPoint[]>(
    () =>
      (data?.complaintPoints ?? []).map((point) => ({
        id: point.id,
        latitude: point.latitude,
        longitude: point.longitude,
        title: `${point.complaint_number} · ${point.title}`,
        description: point.ward,
        status: point.status,
        tone: 'admin',
      })),
    [data],
  )

  return (
    <div className="grid gap-5">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Assigned ward scope</p>
            <h2 className="font-display text-ink mt-2 text-2xl font-semibold">
              {data?.assignedWards.length
                ? data.assignedWards
                    .map((ward) => `Ward ${ward.ward_number} · ${ward.ward_name}`)
                    .join(' / ')
                : 'Loading assigned wards…'}
            </h2>
            <p className="text-muted mt-2 text-xs">
              Scope is resolved by the database from your Ward Admin assignment. No ward
              ID is accepted from this dashboard.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label="From"
              onChange={(event) => setFromDate(event.currentTarget.value)}
              type="date"
              value={fromDate}
            />
            <TextField
              label="To"
              onChange={(event) => setToDate(event.currentTarget.value)}
              type="date"
              value={toDate}
            />
          </div>
        </div>
      </Card>

      {error && (
        <ErrorState
          description={error}
          onRetry={() => {
            setError(null)
            setRevision((value) => value + 1)
          }}
        />
      )}
      {loading && (
        <Card aria-busy="true">
          <p className="text-muted py-8 text-center text-sm">
            Loading ward data from Supabase…
          </p>
        </Card>
      )}
      {summary && !loading && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Ward citizens" value={summary.total_citizens} />
            <StatCard label="Ward workers" value={summary.total_workers} />
            <StatCard label="Total complaints" value={summary.total_complaints} />
            <StatCard
              label="Pending complaints"
              value={summary.pending_complaints}
              tone="text-warning"
            />
            <StatCard
              label="In-progress complaints"
              value={summary.in_progress_complaints}
            />
            <StatCard
              label="Resolved complaints"
              value={summary.resolved_complaints}
              tone="text-neon"
            />
            <StatCard label="Assigned tasks" value={summary.assigned_tasks} />
            <StatCard
              label="Collection progress"
              value={`${progress}%`}
              hint={`${summary.completed_tasks} completed / ${summary.assigned_tasks + summary.completed_tasks} tasks`}
            />
            <StatCard
              label="Collected waste"
              value={kg(summary.collected_kg)}
              hint={`${summary.collection_records} records`}
            />
            <StatCard
              label="Active workers"
              value={summary.active_workers}
              tone="text-neon"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => onOpenSection('complaints')}>Verify complaints</Button>
            <Button onClick={() => onOpenSection('workers')} variant="secondary">
              Assign / reassign workers
            </Button>
            <Button onClick={() => onOpenSection('collection')} variant="secondary">
              Manage schedules
            </Button>
            <Button onClick={() => onOpenSection('live_map')} variant="secondary">
              Open ward map & worker GPS
            </Button>
            <Button onClick={() => onOpenSection('analytics')} variant="secondary">
              View local reports
            </Button>
          </div>

          <Card>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-ink text-lg font-semibold">
                  Assigned ward comparison
                </h2>
                <p className="text-muted mt-1 text-xs">
                  Every row is returned from the current user's assigned-ward scope.
                </p>
              </div>
              <StatusBadge tone="info">{data.assignedWards.length} assigned</StatusBadge>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[60rem] text-left text-sm">
                <thead className="text-muted border-line border-b text-xs uppercase">
                  <tr>
                    <th className="px-3 py-3">Ward</th>
                    <th className="px-3 py-3">Citizens</th>
                    <th className="px-3 py-3">Workers</th>
                    <th className="px-3 py-3">Complaints</th>
                    <th className="px-3 py-3">Pending</th>
                    <th className="px-3 py-3">In progress</th>
                    <th className="px-3 py-3">Resolved</th>
                    <th className="px-3 py-3">Assigned tasks</th>
                    <th className="px-3 py-3">Collection</th>
                  </tr>
                </thead>
                <tbody>
                  {data.assignedWards.map((ward) => (
                    <tr className="border-line border-b" key={ward.ward_id}>
                      <td className="text-ink px-3 py-3 font-medium">
                        {ward.ward_number} · {ward.ward_name}
                      </td>
                      <td className="px-3 py-3">{ward.citizens}</td>
                      <td className="px-3 py-3">{ward.workers}</td>
                      <td className="px-3 py-3">{ward.complaints}</td>
                      <td className="px-3 py-3">{ward.pending}</td>
                      <td className="px-3 py-3">{ward.in_progress}</td>
                      <td className="px-3 py-3">{ward.resolved}</td>
                      <td className="px-3 py-3">{ward.assigned_tasks}</td>
                      <td className="px-3 py-3">{kg(ward.collected_kg)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <h2 className="font-display text-ink text-lg font-semibold">
                Ward complaint and collection trend
              </h2>
              <div className="mt-4 h-72">
                <ResponsiveContainer height="100%" width="100%">
                  <LineChart data={data.monthlyTrends}>
                    <CartesianGrid stroke="#cfe3d6" strokeDasharray="3 3" />
                    <XAxis dataKey="month" stroke="#567363" />
                    <YAxis allowDecimals={false} stroke="#567363" />
                    <Tooltip />
                    <Legend />
                    <Line
                      dataKey="complaints"
                      name="Complaints"
                      stroke="#0284c7"
                      strokeWidth={2}
                    />
                    <Line
                      dataKey="resolved"
                      name="Resolved"
                      stroke="#0a7a4b"
                      strokeWidth={2}
                    />
                    <Line
                      dataKey="collections"
                      name="Collections"
                      stroke="#d97706"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <h2 className="font-display text-ink text-lg font-semibold">
                Worker performance
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                  <thead className="text-muted border-line border-b text-xs uppercase">
                    <tr>
                      <th className="px-2 py-2">Worker</th>
                      <th className="px-2 py-2">Assigned</th>
                      <th className="px-2 py-2">Completed</th>
                      <th className="px-2 py-2">Collected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workerPerformance.map((worker) => (
                      <tr className="border-line border-b" key={worker.worker_id}>
                        <td className="px-2 py-2 font-medium">{worker.worker}</td>
                        <td className="px-2 py-2">{worker.assigned}</td>
                        <td className="px-2 py-2">{worker.completed}</td>
                        <td className="px-2 py-2">{kg(worker.collected_kg)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
            <Card>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-ink text-lg font-semibold">
                    Ward complaint map
                  </h2>
                  <p className="text-muted mt-1 text-xs">
                    Only complaint coordinates inside your assigned wards are returned.
                  </p>
                </div>
                <StatusBadge tone="info">{mapPoints.length} mapped</StatusBadge>
              </div>
              <div className="mt-4">
                <ComplaintLocationMap points={mapPoints} />
              </div>
            </Card>
            <Card>
              <h2 className="font-display text-ink text-lg font-semibold">
                Complaint history & notifications
              </h2>
              <div className="mt-4 grid gap-3">
                {data.recentActivities.map((activity) => (
                  <div className="border-line border-b pb-3" key={activity.id}>
                    <p className="text-ink text-sm font-medium">
                      {activity.action.replaceAll('_', ' ')}
                    </p>
                    <p className="text-muted mt-1 text-xs">
                      {activity.entity_type} ·{' '}
                      {new Date(activity.created_at).toLocaleString()}
                    </p>
                  </div>
                ))}
                {data.recentNotifications.map((notification) => (
                  <div className="border-line border-b pb-3" key={notification.id}>
                    <p className="text-ink text-sm font-medium">{notification.title}</p>
                    <p className="text-muted mt-1 text-xs">{notification.message}</p>
                  </div>
                ))}
                {!data.recentActivities.length && !data.recentNotifications.length && (
                  <p className="text-muted text-sm">No local activity recorded.</p>
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

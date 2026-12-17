import { useEffect, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import {
  getSuperAdminDashboard,
  type SuperAdminDashboard as DashboardData,
} from '../../../services/adminDashboardService.ts'
import {
  exportMunicipalPdfReport,
  exportRowsToCsv,
} from '../../../utils/exportReports.ts'
import { ComplaintLocationMap, type MapPoint } from '../../maps/LocationMaps.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { StatCard } from '../shared/StatCard.tsx'

const chartColors = ['#0a7a4b', '#0284c7', '#d97706', '#dc2626', '#7c3aed', '#16a34a']

function isoToday(): string {
  return new Date().toISOString().slice(0, 10)
}

function isoDaysAgo(days: number): string {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

function formatKg(value: number): string {
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg`
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <h2 className="font-display text-ink text-lg font-semibold">{title}</h2>
      <div className="mt-4 h-72">{children}</div>
    </Card>
  )
}

export function SuperAdminDashboard() {
  const [fromDate, setFromDate] = useState(isoDaysAgo(29))
  const [toDate, setToDate] = useState(isoToday())
  const [data, setData] = useState<DashboardData | null>(null)
  const [search, setSearch] = useState('')
  const [wardFilter, setWardFilter] = useState('all')
  const [revision, setRevision] = useState(0)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getSuperAdminDashboard(fromDate, toDate)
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

  const visibleWards = useMemo(() => {
    if (!data) return []
    const term = search.trim().toLowerCase()
    return data.wardComparison.filter((ward) => {
      const matchesWard = wardFilter === 'all' || ward.ward_id === wardFilter
      const matchesSearch =
        !term || `${ward.ward_number} ${ward.ward_name}`.toLowerCase().includes(term)
      return matchesWard && matchesSearch
    })
  }, [data, search, wardFilter])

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

  const requestKey = `${fromDate}:${toDate}`
  const loading = loadedKey !== requestKey
  const summary = data?.summary
  const exportWards = () => {
    if (!data) return
    exportRowsToCsv(
      data.wardComparison.map((ward) => ({
        ward_number: ward.ward_number,
        ward_name: ward.ward_name,
        citizens: ward.citizens,
        workers: ward.workers,
        complaints: ward.complaints,
        pending: ward.pending,
        verified: ward.verified,
        assigned: ward.assigned,
        in_progress: ward.in_progress,
        resolved: ward.resolved,
        rejected: ward.rejected,
        collection_records: ward.collection_records,
        collected_kg: ward.collected_kg,
      })),
      `ward-comparison-${fromDate}-${toDate}.csv`,
    )
  }

  async function exportPdf() {
    if (!data) return
    await exportMunicipalPdfReport({
      title: 'Municipality-wide waste analytics',
      subtitle: `Period: ${fromDate} to ${toDate}`,
      fileName: `municipal-analytics-${fromDate}-${toDate}.pdf`,
      summaryPairs: [
        ['Total complaints', data.summary.total_complaints],
        ['Pending complaints', data.summary.pending_complaints],
        ['Resolved complaints', data.summary.resolved_complaints],
        ['Waste collected', `${data.summary.total_waste_collected_kg} kg`],
      ],
      sections: [
        {
          title: 'Monthly trends',
          columns: ['Month', 'Complaints', 'Resolved', 'Collections'],
          rows: data.monthlyTrends.map((row) => [
            row.month,
            row.complaints,
            row.resolved,
            row.collections,
          ]),
        },
        {
          title: 'Ward comparison',
          columns: ['Ward', 'Complaints', 'Pending', 'Resolved', 'Collected (kg)'],
          rows: data.wardComparison.map((row) => [
            row.ward_name,
            row.complaints,
            row.pending,
            row.resolved,
            row.collected_kg,
          ]),
        },
        {
          title: 'Worker performance',
          columns: ['Worker', 'Assigned', 'Completed', 'Collected (kg)'],
          rows: data.workerPerformance.map((row) => [
            row.worker,
            row.assigned,
            row.completed,
            row.collected_kg,
          ]),
        },
      ],
    })
  }

  return (
    <div className="grid gap-5">
      <Card>
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_1.4fr_auto] md:items-end">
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
          <TextField
            label="Search wards"
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Ward number or name"
            value={search}
          />
          <Button disabled={!data} onClick={exportWards} variant="secondary">
            Export ward CSV
          </Button>
          <Button disabled={!data} onClick={() => void exportPdf()} variant="secondary">
            Export PDF
          </Button>
          <Button disabled={!data} onClick={() => window.print()} variant="secondary">
            Print report
          </Button>
        </div>
        <p className="text-muted mt-3 text-xs">
          All figures are queried from Supabase for {fromDate} through {toDate}. Empty
          results remain zero; no values are estimated.
        </p>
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
            Loading municipal aggregates from Supabase…
          </p>
        </Card>
      )}
      {summary && !loading && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Total wards" value={summary.total_wards} tone="text-neon" />
            <StatCard label="Total citizens" value={summary.total_citizens} />
            <StatCard label="Total workers" value={summary.total_workers} />
            <StatCard label="Total complaints" value={summary.total_complaints} />
            <StatCard
              label="Active workers"
              value={summary.active_workers}
              tone="text-neon"
            />
            <StatCard
              label="Pending complaints"
              value={summary.pending_complaints}
              tone="text-warning"
            />
            <StatCard label="Verified complaints" value={summary.verified_complaints} />
            <StatCard label="Assigned complaints" value={summary.assigned_complaints} />
            <StatCard
              label="In-progress complaints"
              value={summary.in_progress_complaints}
            />
            <StatCard
              label="Resolved complaints"
              value={summary.resolved_complaints}
              tone="text-neon"
            />
            <StatCard
              label="Rejected complaints"
              value={summary.rejected_complaints}
              tone="text-danger"
            />
            <StatCard
              label="Waste collected"
              value={formatKg(summary.total_waste_collected_kg)}
              hint={`${summary.collection_records} collection records`}
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Monthly complaint and collection trends">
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
            </ChartCard>
            <ChartCard title="Waste category distribution">
              <ResponsiveContainer height="100%" width="100%">
                <PieChart>
                  <Pie
                    data={data.categoryBreakdown}
                    dataKey="complaints"
                    nameKey="category"
                    label
                    outerRadius={95}
                  >
                    {data.categoryBreakdown.map((entry, index) => (
                      <Cell
                        fill={chartColors[index % chartColors.length]}
                        key={entry.category}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-ink text-lg font-semibold">
                  Ward comparison
                </h2>
                <p className="text-muted mt-1 text-xs">
                  Citizens, workforce, complaint status, and verified collection totals.
                </p>
              </div>
              <SelectField
                label="Filter ward"
                onChange={(event) => setWardFilter(event.currentTarget.value)}
                options={[
                  { label: 'All wards', value: 'all' },
                  ...data.wardComparison.map((ward) => ({
                    label: `${ward.ward_number} · ${ward.ward_name}`,
                    value: ward.ward_id,
                  })),
                ]}
                value={wardFilter}
              />
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[78rem] text-left text-sm">
                <thead className="text-muted border-line border-b text-xs uppercase">
                  <tr>
                    {[
                      'Ward',
                      'Citizens',
                      'Workers',
                      'Complaints',
                      'Pending',
                      'Verified',
                      'Assigned',
                      'In-progress',
                      'Resolved',
                      'Rejected',
                      'Collections',
                      'Collected',
                    ].map((heading) => (
                      <th className="px-3 py-3" key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleWards.map((ward) => (
                    <tr className="border-line border-b" key={ward.ward_id}>
                      <td className="text-ink px-3 py-3 font-medium">
                        {ward.ward_number} · {ward.ward_name}
                      </td>
                      <td className="px-3 py-3">{ward.citizens}</td>
                      <td className="px-3 py-3">{ward.workers}</td>
                      <td className="px-3 py-3">{ward.complaints}</td>
                      <td className="px-3 py-3">{ward.pending}</td>
                      <td className="px-3 py-3">{ward.verified}</td>
                      <td className="px-3 py-3">{ward.assigned}</td>
                      <td className="px-3 py-3">{ward.in_progress}</td>
                      <td className="px-3 py-3">{ward.resolved}</td>
                      <td className="px-3 py-3">{ward.rejected}</td>
                      <td className="px-3 py-3">{ward.collection_records}</td>
                      <td className="px-3 py-3">{formatKg(ward.collected_kg)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visibleWards.length && (
                <p className="text-muted py-6 text-center text-sm">
                  No wards match the current filter.
                </p>
              )}
            </div>
          </Card>

          <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
            <Card>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-ink text-lg font-semibold">
                    Global complaint map
                  </h2>
                  <p className="text-muted mt-1 text-xs">
                    Showing up to 2,000 real complaint coordinates in the selected period.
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
                        <td className="px-2 py-2">{formatKg(worker.collected_kg)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <h2 className="font-display text-ink text-lg font-semibold">
                Recent activities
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
                {!data.recentActivities.length && (
                  <p className="text-muted text-sm">No activity recorded.</p>
                )}
              </div>
            </Card>
            <Card>
              <h2 className="font-display text-ink text-lg font-semibold">
                Notifications
              </h2>
              <div className="mt-4 grid gap-3">
                {data.recentNotifications.map((notification) => (
                  <div className="border-line border-b pb-3" key={notification.id}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-ink text-sm font-medium">{notification.title}</p>
                      {!notification.is_read && (
                        <StatusBadge tone="success">New</StatusBadge>
                      )}
                    </div>
                    <p className="text-muted mt-1 text-xs">{notification.message}</p>
                    <p className="text-muted mt-1 text-[0.68rem]">
                      {new Date(notification.created_at).toLocaleString()}
                    </p>
                  </div>
                ))}
                {!data.recentNotifications.length && (
                  <p className="text-muted text-sm">No notifications recorded.</p>
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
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
import {
  getAdminAnalytics,
  type AnalyticsData,
} from '../../../services/adminAnalyticsService.ts'
import {
  listWardCleanlinessRanking,
  type AdminCategory,
  type AdminWard,
  type AdminWorker,
  type WardCleanlinessRank,
} from '../../../services/adminService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import {
  exportMunicipalPdfReport,
  exportRowsToCsv,
} from '../../../utils/exportReports.ts'
import { StatCard } from '../shared/StatCard.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'

const colors = ['#0a7a4b', '#0284c7', '#d97706', '#dc2626', '#7c3aed', '#16a34a']
type Period = 'today' | '7d' | '30d' | 'month' | 'year' | 'custom'
function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}
function periodDates(period: Period): { from: string; to: string } {
  const today = new Date()
  const to = isoDate(today)
  if (period === 'today') return { from: to, to }
  const days =
    period === '7d'
      ? 6
      : period === '30d'
        ? 29
        : period === 'month'
          ? today.getUTCDate() - 1
          : period === 'year'
            ? 364
            : 0
  const from = new Date(today)
  from.setUTCDate(from.getUTCDate() - days)
  return { from: isoDate(from), to }
}
function formatPercent(value: number | null): string {
  return value === null ? 'No data' : `${(value * 100).toFixed(1)}%`
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <h3 className="font-display text-ink text-lg font-semibold">{title}</h3>
      <div className="mt-4 h-72">{children}</div>
    </Card>
  )
}

export function AdminAnalytics({
  wards,
  categories,
  workers,
}: {
  wards: AdminWard[] | null
  categories: AdminCategory[] | null
  workers: AdminWorker[] | null
}) {
  const [period, setPeriod] = useState<Period>('30d')
  const dates = period === 'custom' ? null : periodDates(period)
  const [from, setFrom] = useState(dates?.from ?? '')
  const [to, setTo] = useState(dates?.to ?? '')
  const [wardId, setWardId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [workerId, setWorkerId] = useState('')
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [ranking, setRanking] = useState<WardCleanlinessRank[]>([])
  const [reportPage, setReportPage] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [pdfBusy, setPdfBusy] = useState(false)
  const requestKey = JSON.stringify({ from, to, wardId, categoryId, workerId })

  useEffect(() => {
    if (!from || !to) return
    let active = true
    void Promise.all([
      getAdminAnalytics({ from, to, wardId, categoryId, workerId }),
      listWardCleanlinessRanking(),
    ])
      .then(([result, rankRows]) => {
        if (active) {
          setData(result)
          const allowedWardSet = new Set((wards ?? []).map((w) => w.id))
          setRanking(
            wards?.length
              ? rankRows.filter((r) => allowedWardSet.has(r.ward_id))
              : rankRows,
          )
          setReportPage(0)
          setError(null)
          setLoadedKey(requestKey)
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(getFriendlyAuthError(requestError))
          setLoadedKey(requestKey)
        }
      })
    return () => {
      active = false
    }
  }, [from, to, wardId, categoryId, workerId, requestKey, wards])

  const loading = Boolean(from && to) && loadedKey !== requestKey
  const reportRows = data?.complaintReport ?? []
  const reportPageSize = 50
  const visibleReportRows = reportRows.slice(
    reportPage * reportPageSize,
    (reportPage + 1) * reportPageSize,
  )

  const exportCsv = (rows: Array<Record<string, unknown>>, name: string) => {
    exportRowsToCsv(rows, `${name}-${from}-${to}.csv`)
  }

  const handleExportPdf = async () => {
    if (!data) return
    setPdfBusy(true)
    try {
      await exportMunicipalPdfReport({
        title: 'Municipal Waste Operations Report',
        subtitle: `Period: ${from} to ${to}`,
        fileName: `cleancity-report-${from}-${to}.pdf`,
        summaryPairs: [
          ['Total Complaints', data.totals.complaints],
          ['Pending Complaints', data.totals.pending],
          ['Resolved Complaints', data.totals.resolved],
          ['Collection Efficiency', formatPercent(data.totals.collectionEfficiency)],
          [
            'Avg Resolution Time',
            data.totals.averageResolutionHours === null
              ? 'No data'
              : `${data.totals.averageResolutionHours.toFixed(1)} h`,
          ],
        ],
        sections: [
          {
            title: 'Ward Comparison & Cleanliness Ranking',
            columns: ['Ward', 'Total', 'Resolved', 'Pending', 'Collected (kg)', 'Score'],
            rows: ranking.map((r) => [
              `Ward ${r.ward_number} · ${r.ward_name}`,
              r.total_complaints,
              r.resolved_complaints,
              r.pending_complaints,
              r.collected_kg,
              r.cleanliness_score ?? 'No data',
            ]),
          },
          {
            title: 'Worker Performance',
            columns: ['Worker', 'Assigned', 'Completed', 'Efficiency', 'Collected (kg)'],
            rows: data.workerPerformance.map((w) => [
              w.worker,
              w.assigned,
              w.completed,
              formatPercent(w.efficiency),
              w.collectedKg,
            ]),
          },
          {
            title: 'Recent Complaints (Top 50)',
            columns: ['Complaint #', 'Status', 'Category', 'Ward', 'Created'],
            rows: data.complaintReport
              .slice(0, 50)
              .map((c) => [
                c.complaint,
                c.status,
                c.category,
                c.ward,
                new Date(c.created).toLocaleDateString(),
              ]),
          },
        ],
      })
    } finally {
      setPdfBusy(false)
    }
  }

  const empty =
    !loading && data && data.totals.complaints === 0 && data.totals.tasks === 0
  const wardChart = useMemo(() => data?.wardWaste ?? [], [data])

  return (
    <div className="grid gap-5 print:block">
      <Card className="print:hidden">
        <div className="grid gap-4 md:grid-cols-3">
          <SelectField
            label="Date range"
            onChange={(e) => {
              const next = e.currentTarget.value as Period
              setPeriod(next)
              if (next !== 'custom') {
                const nextDates = periodDates(next)
                setFrom(nextDates.from)
                setTo(nextDates.to)
              }
            }}
            options={[
              { label: 'Today', value: 'today' },
              { label: 'Last 7 days', value: '7d' },
              { label: 'Last 30 days', value: '30d' },
              { label: 'Monthly', value: 'month' },
              { label: 'Yearly', value: 'year' },
              { label: 'Custom', value: 'custom' },
            ]}
            value={period}
          />
          <SelectField
            label="Ward"
            onChange={(e) => setWardId(e.currentTarget.value)}
            options={[
              { label: 'All permitted wards', value: '' },
              ...(wards ?? []).map((ward) => ({
                label: `${ward.ward_number} · ${ward.ward_name}`,
                value: ward.id,
              })),
            ]}
            value={wardId}
          />
          <SelectField
            label="Waste category"
            onChange={(e) => setCategoryId(e.currentTarget.value)}
            options={[
              { label: 'All categories', value: '' },
              ...(categories ?? []).map((category) => ({
                label: category.name,
                value: category.id,
              })),
            ]}
            value={categoryId}
          />
          <SelectField
            label="Worker"
            onChange={(e) => setWorkerId(e.currentTarget.value)}
            options={[
              { label: 'All workers', value: '' },
              ...(workers ?? []).map((worker) => ({
                label: `${worker.employee_number} · ${worker.profile.full_name ?? 'Unnamed'}`,
                value: worker.id,
              })),
            ]}
            value={workerId}
          />
          {period === 'custom' && (
            <>
              <TextField
                label="From"
                onChange={(e) => setFrom(e.currentTarget.value)}
                type="date"
                value={from}
              />
              <TextField
                label="To"
                onChange={(e) => setTo(e.currentTarget.value)}
                type="date"
                value={to}
              />
            </>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            disabled={!data}
            loading={pdfBusy}
            onClick={() => void handleExportPdf()}
          >
            Export PDF report
          </Button>
          <Button disabled={!data} onClick={() => window.print()} variant="secondary">
            Print view
          </Button>
          <Button
            disabled={!data}
            onClick={() => exportCsv(data?.complaintReport ?? [], 'complaint-report')}
            variant="secondary"
          >
            Complaints CSV
          </Button>
          <Button
            disabled={!data}
            onClick={() => exportCsv(data?.collectionReport ?? [], 'collection-report')}
            variant="secondary"
          >
            Collections CSV
          </Button>
          <Button
            disabled={!data}
            onClick={() =>
              exportCsv(data?.workerPerformance ?? [], 'worker-performance-report')
            }
            variant="secondary"
          >
            Workers CSV
          </Button>
          <Button
            disabled={!data}
            onClick={() => exportCsv(data?.wardReport ?? [], 'ward-performance-report')}
            variant="secondary"
          >
            Wards CSV
          </Button>
        </div>
      </Card>
      {error && <ErrorState description={error} />}
      {loading && (
        <Card aria-busy="true">
          <p className="text-muted py-8 text-center text-sm">
            Calculating analytics from Supabase records…
          </p>
        </Card>
      )}
      {empty && (
        <Card>
          <p className="text-muted py-8 text-center text-sm">
            No records match the selected filters. No statistics are being estimated.
          </p>
        </Card>
      )}
      {data && !loading && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard
              label="Total complaints"
              tone="text-neon"
              value={data.totals.complaints}
            />
            <StatCard
              label="Pending complaints"
              tone="text-neon"
              value={data.totals.pending}
            />
            <StatCard
              label="Resolved complaints"
              tone="text-neon"
              value={data.totals.resolved}
            />
            <StatCard
              label="Collection efficiency"
              tone="text-neon"
              value={formatPercent(data.totals.collectionEfficiency)}
            />
            <StatCard
              label="Avg resolution"
              tone="text-neon"
              value={
                data.totals.averageResolutionHours === null
                  ? 'No data'
                  : `${data.totals.averageResolutionHours.toFixed(1)} h`
              }
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Monthly complaint trends">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.complaintTrend}>
                  <CartesianGrid stroke="#cfe3d6" strokeDasharray="3 3" />
                  <XAxis dataKey="period" stroke="#567363" />
                  <YAxis allowDecimals={false} stroke="#567363" />
                  <Tooltip />
                  <Legend />
                  <Line dataKey="complaints" stroke="#0284c7" strokeWidth={2} />
                  <Line dataKey="resolved" stroke="#0a7a4b" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Weekly collection statistics">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.collectionTrend}>
                  <CartesianGrid stroke="#cfe3d6" strokeDasharray="3 3" />
                  <XAxis dataKey="period" stroke="#567363" />
                  <YAxis allowDecimals={false} stroke="#567363" />
                  <Tooltip />
                  <Bar dataKey="collections" fill="#0a7a4b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Ward comparison: Pending vs Resolved">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.wardComparison}>
                  <CartesianGrid stroke="#cfe3d6" strokeDasharray="3 3" />
                  <XAxis dataKey="ward" stroke="#567363" />
                  <YAxis allowDecimals={false} stroke="#567363" />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="pendingComplaints" fill="#d97706" name="Pending" />
                  <Bar dataKey="resolvedComplaints" fill="#0a7a4b" name="Resolved" />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Ward-wise waste collected (kg)">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={wardChart} layout="vertical">
                  <CartesianGrid stroke="#cfe3d6" strokeDasharray="3 3" />
                  <XAxis type="number" stroke="#567363" />
                  <YAxis dataKey="ward" type="category" width={110} stroke="#567363" />
                  <Tooltip />
                  <Bar dataKey="quantityKg" fill="#0284c7" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <ChartCard title="Waste category distribution">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.categoryDistribution}
                  dataKey="complaints"
                  nameKey="category"
                  outerRadius={90}
                  label
                >
                  {data.categoryDistribution.map((entry, index) => (
                    <Cell fill={colors[index % colors.length]} key={entry.category} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-ink text-lg font-semibold">
                Ward Cleanliness Ranking
              </h3>
              <StatusBadge tone="info">
                Computed from live resolution & ratings
              </StatusBadge>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead className="text-muted border-line border-b text-xs uppercase">
                  <tr>
                    <th className="px-3 py-3">Rank</th>
                    <th className="px-3 py-3">Ward</th>
                    <th className="px-3 py-3">Total</th>
                    <th className="px-3 py-3">Resolved</th>
                    <th className="px-3 py-3">Pending</th>
                    <th className="px-3 py-3">Collected</th>
                    <th className="px-3 py-3">Avg Rating</th>
                    <th className="px-3 py-3">Cleanliness Score</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((row, idx) => (
                    <tr className="border-line border-b" key={row.ward_id}>
                      <td className="text-neon px-3 py-3 font-semibold">#{idx + 1}</td>
                      <td className="text-ink px-3 py-3 font-medium">
                        Ward {row.ward_number} · {row.ward_name}
                      </td>
                      <td className="px-3 py-3">{row.total_complaints}</td>
                      <td className="px-3 py-3">{row.resolved_complaints}</td>
                      <td className="px-3 py-3">{row.pending_complaints}</td>
                      <td className="px-3 py-3">{row.collected_kg} kg</td>
                      <td className="px-3 py-3">
                        {row.avg_rating !== null ? `${row.avg_rating} / 5` : 'No ratings'}
                      </td>
                      <td className="px-3 py-3">
                        {row.cleanliness_score !== null ? (
                          <StatusBadge
                            tone={
                              row.cleanliness_score >= 75
                                ? 'success'
                                : row.cleanliness_score >= 45
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {row.cleanliness_score} / 100
                          </StatusBadge>
                        ) : (
                          <span className="text-muted text-xs">Awaiting data</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 className="font-display text-ink text-lg font-semibold">
              Worker performance analytics
            </h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[42rem] text-left text-sm">
                <thead className="text-muted border-line border-b text-xs uppercase">
                  <tr>
                    <th className="px-3 py-3">Worker</th>
                    <th className="px-3 py-3">Assigned</th>
                    <th className="px-3 py-3">Completed</th>
                    <th className="px-3 py-3">Efficiency</th>
                    <th className="px-3 py-3">Avg completion</th>
                    <th className="px-3 py-3">Collected (kg)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.workerPerformance.map((row) => (
                    <tr className="border-line border-b" key={row.worker}>
                      <td className="text-ink px-3 py-3 font-medium">{row.worker}</td>
                      <td className="px-3 py-3">{row.assigned}</td>
                      <td className="px-3 py-3">{row.completed}</td>
                      <td className="px-3 py-3">{formatPercent(row.efficiency)}</td>
                      <td className="px-3 py-3">
                        {row.averageCompletionHours === null
                          ? 'No data'
                          : `${row.averageCompletionHours.toFixed(1)} h`}
                      </td>
                      <td className="px-3 py-3">{row.collectedKg} kg</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 className="font-display text-ink text-lg font-semibold">
              Complaint report
            </h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[48rem] text-left text-sm">
                <thead className="text-muted border-line border-b text-xs uppercase">
                  <tr>
                    <th className="px-3 py-3">Complaint</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Ward</th>
                    <th className="px-3 py-3">Created</th>
                    <th className="px-3 py-3">Resolved</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleReportRows.map((row) => (
                    <tr className="border-line border-b" key={row.complaint}>
                      <td className="px-3 py-3">{row.complaint}</td>
                      <td className="px-3 py-3">{row.status}</td>
                      <td className="px-3 py-3">{row.category}</td>
                      <td className="px-3 py-3">{row.ward}</td>
                      <td className="px-3 py-3">
                        {new Date(row.created).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-3">
                        {row.resolved ? new Date(row.resolved).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {reportRows.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-muted text-xs">
                    Showing {reportPage * reportPageSize + 1}–
                    {Math.min((reportPage + 1) * reportPageSize, reportRows.length)} of{' '}
                    {reportRows.length}; CSV & PDF exports cover full filtered data.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      disabled={reportPage === 0}
                      onClick={() => setReportPage((page) => Math.max(0, page - 1))}
                      size="sm"
                      variant="secondary"
                    >
                      Previous
                    </Button>
                    <Button
                      disabled={(reportPage + 1) * reportPageSize >= reportRows.length}
                      onClick={() => setReportPage((page) => page + 1)}
                      size="sm"
                      variant="secondary"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

import { motion, useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  FileText,
  LoaderCircle,
  Plus,
} from 'lucide-react'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import {
  formatComplaintStatus,
  formatDashboardDate,
  getComplaintStatusTone,
} from './citizenUi.ts'
import type {
  ComplaintRecord,
  DashboardSummary,
} from '../../../services/citizenService.ts'
import {
  getCitizenWardStatistics,
  type CitizenWardStatistics,
} from '../../../services/citizenService.ts'

interface CitizenOverviewProps {
  userId: string
  summary: DashboardSummary
  onReport: () => void
  onOpenComplaint: (complaintId: string) => void
  onViewComplaints: () => void
}

export function CitizenOverview({
  userId,
  summary,
  onReport,
  onOpenComplaint,
  onViewComplaints,
}: CitizenOverviewProps) {
  const reduceMotion = useReducedMotion()
  const [wardStats, setWardStats] = useState<CitizenWardStatistics | null>(null)
  useEffect(() => {
    let active = true
    void getCitizenWardStatistics()
      .then((stats) => {
        if (active) setWardStats(stats)
      })
      .catch(() => {
        if (active) setWardStats(null)
      })
    return () => {
      active = false
    }
  }, [userId])
  const stats = [
    {
      label: 'Total complaints',
      value: summary.total,
      icon: FileText,
      color: 'text-neon',
    },
    { label: 'Pending', value: summary.pending, icon: Clock3, color: 'text-warning' },
    {
      label: 'In progress',
      value: summary.inProgress,
      icon: LoaderCircle,
      color: 'text-info',
    },
    {
      label: 'Resolved',
      value: summary.resolved,
      icon: CheckCircle2,
      color: 'text-neon',
    },
  ]

  return (
    <div className="grid gap-6">
      <div className="border-emerald/25 relative overflow-hidden rounded-3xl border bg-[linear-gradient(130deg,#065a37,#0a7a4b_72%)] px-6 py-7 text-white sm:px-8 sm:py-9">
        <div className="relative z-10 max-w-2xl">
          <p className="text-[0.65rem] font-semibold tracking-[0.18em] text-emerald-100 uppercase">
            CITIZEN DASHBOARD
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold tracking-[-0.05em] text-white sm:text-4xl">
            Cleaner neighborhoods start here.
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50">
            Report an issue with real GPS, follow its progress, and help your community
            stay informed.
          </p>
          <Button
            className="mt-6 !border-white/25 !bg-white !text-[#065a37] hover:!bg-emerald-50"
            leadingIcon={<Plus aria-hidden="true" size={16} />}
            onClick={onReport}
          >
            Report waste
          </Button>
        </div>
        <div
          aria-hidden="true"
          className="border-neon/10 pointer-events-none absolute -right-10 -bottom-28 size-72 rounded-full border sm:right-8 sm:size-96"
        />
        <div
          aria-hidden="true"
          className="border-neon/10 pointer-events-none absolute -right-4 -bottom-20 size-56 rounded-full border sm:right-14 sm:size-72"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, color }, index) => (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 10 }}
            key={label}
            transition={{ delay: reduceMotion ? 0 : index * 0.04, duration: 0.22 }}
          >
            <Card className="h-full">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-muted text-xs font-medium">{label}</p>
                  <p className="font-display text-ink mt-3 text-3xl font-semibold tracking-tight">
                    {value.toLocaleString()}
                  </p>
                </div>
                <span className="border-line bg-abyss flex size-10 items-center justify-center rounded-xl border">
                  <Icon aria-hidden="true" className={color} size={18} />
                </span>
              </div>
            </Card>
          </motion.div>
        ))}
      </div>

      {wardStats && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">PUBLIC WARD STATISTICS · LAST 30 DAYS</p>
              <h3 className="font-display text-ink mt-1 text-lg font-semibold">
                Ward {wardStats.wardNumber} · {wardStats.wardName}
              </h3>
            </div>
            <StatusBadge tone="info">Community view</StatusBadge>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="border-line rounded-xl border p-3">
              <p className="text-muted text-xs">Reports</p>
              <p className="text-ink mt-1 text-xl font-semibold">
                {wardStats.complaints30d}
              </p>
            </div>
            <div className="border-line rounded-xl border p-3">
              <p className="text-muted text-xs">Resolved</p>
              <p className="text-ink mt-1 text-xl font-semibold">
                {wardStats.resolved30d}
              </p>
            </div>
            <div className="border-line rounded-xl border p-3">
              <p className="text-muted text-xs">Collected</p>
              <p className="text-ink mt-1 text-xl font-semibold">
                {wardStats.collectedKg.toLocaleString()} kg
              </p>
            </div>
          </div>
          <p className="text-muted mt-3 text-xs">
            Ward cleanliness score:{' '}
            {wardStats.cleanlinessScore === null
              ? 'Awaiting enough records'
              : `${wardStats.cleanlinessScore} / 100`}
            . Values are anonymized aggregates from Supabase.
          </p>
        </Card>
      )}

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-6">
          <div>
            <p className="text-muted text-[0.63rem] font-semibold tracking-[0.16em] uppercase">
              ACTIVITY
            </p>
            <h3 className="font-display text-ink mt-1 text-lg font-semibold">
              Recent complaints
            </h3>
          </div>
          <Button
            onClick={onViewComplaints}
            size="sm"
            trailingIcon={<ArrowUpRight aria-hidden="true" size={14} />}
            variant="ghost"
          >
            View all
          </Button>
        </div>
        {summary.recentComplaints.length === 0 ? (
          <div className="px-5 pb-5 sm:px-6">
            <EmptyState
              action={
                <Button onClick={onReport} size="sm">
                  Submit your first report
                </Button>
              }
              description="Your submitted reports and their progress will appear here."
              title="No complaints yet"
            />
          </div>
        ) : (
          <div className="divide-line divide-y">
            {summary.recentComplaints.map((complaint: ComplaintRecord) => (
              <button
                className="hover:bg-panel-soft/45 flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition sm:px-6"
                key={complaint.id}
                onClick={() => onOpenComplaint(complaint.id)}
                type="button"
              >
                <span className="min-w-0">
                  <span className="text-neon block text-[0.65rem] font-semibold tracking-wide">
                    {complaint.complaint_number}
                  </span>
                  <span className="text-ink mt-1 block truncate text-sm font-medium">
                    {complaint.title}
                  </span>
                  <span className="text-muted mt-1 block text-xs">
                    {formatDashboardDate(complaint.created_at)}
                  </span>
                </span>
                <StatusBadge tone={getComplaintStatusTone(complaint.status)}>
                  {formatComplaintStatus(complaint.status)}
                </StatusBadge>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

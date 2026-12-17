import { zodResolver } from '@hookform/resolvers/zod'
import { Briefcase, ClipboardCheck, KeyRound, MapPinned, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { StatCard } from '../../components/dashboard/shared/StatCard.tsx'
import type { UserProfile } from '../../services/authService.ts'
import { getFriendlyAuthError } from '../../services/authErrors.ts'
import { updateCitizenProfile } from '../../services/citizenService.ts'
import {
  getWorkerSelfInfo,
  type WorkerSelfInfo,
} from '../../services/complaintWorkflowService.ts'
import { useAuth } from '../../context/useAuth.ts'
import { Button } from '../../components/ui/Button.tsx'
import { Card } from '../../components/ui/Card.tsx'
import { ErrorState } from '../../components/ui/ErrorState.tsx'
import { PageHeader } from '../../components/ui/PageHeader.tsx'
import { StatusBadge } from '../../components/ui/StatusBadge.tsx'
import { TextField } from '../../components/ui/TextField.tsx'

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(160),
  phone: z
    .string()
    .trim()
    .min(7, 'Enter a valid phone number.')
    .max(32)
    .regex(/^\+?[0-9\s().-]+$/, 'Use digits and standard phone punctuation only.'),
  address: z.string().trim().min(3, 'Enter your address.').max(500),
})

type ProfileValues = z.infer<typeof profileSchema>

export function WorkerProfilePage() {
  const { profile, session, refreshProfile } = useAuth()
  const [requestError, setRequestError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [workerInfo, setWorkerInfo] = useState<WorkerSelfInfo | null>(null)
  const [workerInfoError, setWorkerInfoError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: profile?.full_name ?? '',
      phone: profile?.phone ?? '',
      address: profile?.address ?? '',
    },
  })

  useEffect(() => {
    if (!profile?.id) return
    let active = true
    void getWorkerSelfInfo(profile.id)
      .then((info) => {
        if (active) {
          setWorkerInfo(info)
          setWorkerInfoError(null)
        }
      })
      .catch((error: unknown) => {
        if (active) setWorkerInfoError(getFriendlyAuthError(error))
      })
    return () => {
      active = false
    }
  }, [profile?.id])

  if (!profile || !session) return null

  const onSubmit = handleSubmit(async (values) => {
    setRequestError(null)
    setSaved(false)
    try {
      const updated = await updateCitizenProfile({ userId: session.user.id, ...values })
      reset({
        fullName: updated.full_name ?? '',
        phone: updated.phone ?? '',
        address: updated.address ?? '',
      })
      refreshProfile()
      setSaved(true)
    } catch (error) {
      setRequestError(getFriendlyAuthError(error))
    }
  })

  return (
    <div className="grid gap-7">
      <PageHeader
        description="Inspect your assigned ward assignment, employee credentials, and field contact details."
        eyebrow="Worker account"
        title="My profile & assigned ward"
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Employee # / Worker ID"
          tone="text-neon"
          value={workerInfo?.employeeNumber ?? '—'}
        />
        <StatCard
          label="Employment status"
          value={`${profile.account_status} · ${workerInfo ? workerInfo.availabilityStatus.replaceAll('_', ' ') : 'checking'}`}
        />
        <StatCard
          label="Assigned tasks"
          tone="text-warning"
          value={workerInfo ? workerInfo.assignedTaskCount : '—'}
        />
        <StatCard
          label="Completed tasks"
          tone="text-neon"
          value={workerInfo ? workerInfo.completedTaskCount : '—'}
        />
      </div>

      <Card className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow flex items-center gap-1.5">
              <MapPinned aria-hidden="true" size={14} />
              ASSIGNED WARD & CREDENTIALS
            </p>
            <h2 className="font-display text-ink mt-1.5 text-lg font-semibold">
              {workerInfo?.wardNumber
                ? `Ward ${workerInfo.wardNumber} · ${workerInfo.wardName}`
                : 'Ward assignment details'}
            </h2>
          </div>
          {workerInfo && (
            <div className="flex flex-wrap gap-2">
              <StatusBadge
                tone={profile.account_status === 'active' ? 'success' : 'danger'}
              >
                Account: {profile.account_status}
              </StatusBadge>
              <StatusBadge
                dot
                tone={
                  workerInfo.availabilityStatus === 'available' ? 'success' : 'warning'
                }
              >
                Duty: {workerInfo.availabilityStatus.replaceAll('_', ' ')}
              </StatusBadge>
            </div>
          )}
        </div>

        {workerInfoError ? (
          <ErrorState description={workerInfoError} />
        ) : !workerInfo ? (
          <p className="text-muted text-sm">Loading assigned ward details…</p>
        ) : (
          <div className="border-line bg-abyss grid gap-4 rounded-xl border p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <span className="text-muted block text-xs">Worker ID</span>
              <span className="text-ink mt-1 block font-mono text-xs break-all">
                {workerInfo.workerId}
              </span>
              <span className="text-muted mt-1 block text-xs">
                Employee #{workerInfo.employeeNumber}
              </span>
            </div>
            <div>
              <span className="text-muted block text-xs">Assigned ward</span>
              <span className="text-neon mt-1 block font-semibold">
                {workerInfo.wardNumber
                  ? `Ward ${workerInfo.wardNumber} · ${workerInfo.wardName}`
                  : 'Unassigned — contact administrator'}
              </span>
              {workerInfo.wardCode && (
                <span className="text-muted block text-xs">
                  Code: {workerInfo.wardCode}
                </span>
              )}
            </div>
            <div>
              <span className="text-muted block text-xs">Task summary</span>
              <span className="text-ink mt-1 flex items-center gap-1.5 font-semibold">
                <ClipboardCheck aria-hidden="true" className="text-neon" size={14} />
                {workerInfo.assignedTaskCount} assigned · {workerInfo.completedTaskCount}{' '}
                completed
              </span>
              <Link
                className="text-neon hover:text-ink mt-1 inline-flex items-center gap-1 text-xs font-medium"
                to="/worker"
              >
                <Briefcase aria-hidden="true" size={12} />
                Open task workspace
              </Link>
            </div>
            <div>
              <span className="text-muted block text-xs">Ward coverage notes</span>
              <span className="text-mist mt-1 block text-xs leading-5">
                {workerInfo.wardDescription ??
                  'Assigned tasks and navigation routes are filtered to this ward.'}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <span className="text-muted inline-flex items-center gap-1.5">
            <ShieldCheck aria-hidden="true" className="text-neon" size={14} />
            Role and ward permissions are locked to your administrator assignment.
          </span>
          <Link
            className="text-neon hover:text-ink inline-flex items-center gap-1.5 font-semibold"
            to="/forgot-password"
          >
            <KeyRound aria-hidden="true" size={13} />
            Reset / change password
          </Link>
        </div>
      </Card>

      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {requestError && <ErrorState description={requestError} />}
        {saved && (
          <p
            className="border-neon/25 bg-neon/10 text-neon rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            Your profile was updated.
          </p>
        )}
        <Card className="grid gap-5">
          <div>
            <p className="text-neon text-[0.63rem] font-semibold tracking-[0.16em] uppercase">
              CONTACT DETAILS
            </p>
            <p className="text-muted mt-2 text-xs leading-5">
              Email, role, ward, and worker assignment are managed by administrators.
            </p>
          </div>
          <TextField label="Email" readOnly value={profile.email} />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              autoComplete="name"
              error={errors.fullName?.message}
              label="Full name"
              maxLength={160}
              required
              {...register('fullName')}
            />
            <TextField
              autoComplete="tel"
              error={errors.phone?.message}
              label="Phone"
              maxLength={32}
              required
              type="tel"
              {...register('phone')}
            />
          </div>
          <TextField
            autoComplete="street-address"
            error={errors.address?.message}
            label="Address"
            maxLength={500}
            required
            {...register('address')}
          />
          <TextField label="Role" readOnly value="Collection worker" />
          <Button loading={isSubmitting} type="submit">
            Save profile
          </Button>
        </Card>
      </form>
    </div>
  )
}

export type WorkerProfile = UserProfile

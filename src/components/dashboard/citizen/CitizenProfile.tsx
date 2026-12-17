import { zodResolver } from '@hookform/resolvers/zod'
import { Camera, KeyRound, LocateFixed, Lock, ShieldCheck, UserRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import type { z } from 'zod'
import {
  getFriendlyAuthError,
  getFriendlyWorkflowError,
} from '../../../services/authErrors.ts'
import { updatePassword, type UserProfile } from '../../../services/authService.ts'
import {
  detectWardFromCoordinates,
  getCitizenAvatarSignedUrl,
  listPublicWards,
  setCitizenResidentialWard,
  updateCitizenProfile,
  uploadCitizenAvatar,
} from '../../../services/citizenService.ts'
import {
  getCurrentDevicePosition,
  reverseGeocodeCoordinates,
  type DeviceGpsPosition,
} from '../../../services/gpsService.ts'
import type { WardRecord } from '../../../types/waste.ts'
import {
  avatarFileSchema,
  citizenPasswordChangeSchema,
  citizenProfileUpdateSchema,
  evaluateCitizenWardChange,
} from '../../../utils/citizenProfileRules.ts'
import { detectWardLocally } from '../../../utils/geoWard.ts'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { formatDashboardDate } from './citizenUi.ts'

type ProfileValues = z.infer<typeof citizenProfileUpdateSchema>
type PasswordValues = z.infer<typeof citizenPasswordChangeSchema>

interface CitizenProfileProps {
  userId: string
  profile: UserProfile
  refreshProfile: () => void
  onSaved: () => void
}

export function CitizenProfile({
  userId,
  profile,
  refreshProfile,
  onSaved,
}: CitizenProfileProps) {
  const [wards, setWards] = useState<WardRecord[]>([])
  const [wardError, setWardError] = useState<string | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)

  const [gpsLoading, setGpsLoading] = useState(false)
  const [gpsPosition, setGpsPosition] = useState<DeviceGpsPosition | null>(null)
  const [gpsMatchedWardId, setGpsMatchedWardId] = useState<string | null>(null)
  const [gpsNote, setGpsNote] = useState<string | null>(null)

  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordSaved, setPasswordSaved] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(citizenProfileUpdateSchema),
    defaultValues: {
      fullName: profile.full_name ?? '',
      phone: profile.phone ?? '',
      address: profile.address ?? '',
      wardId: profile.ward_id ?? '',
    },
  })

  const passwordForm = useForm<PasswordValues>({
    resolver: zodResolver(citizenPasswordChangeSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  useEffect(() => {
    let active = true
    void listPublicWards()
      .then((availableWards) => {
        if (active) setWards(availableWards)
      })
      .catch((error: unknown) => {
        if (active) setWardError(getFriendlyAuthError(error))
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!profile.avatar_path) {
      void Promise.resolve().then(() => {
        if (active) setAvatarUrl(null)
      })
      return () => {
        active = false
      }
    }
    void getCitizenAvatarSignedUrl(profile.avatar_path).then((signed) => {
      if (active) setAvatarUrl(signed)
    })
    return () => {
      active = false
    }
  }, [profile.avatar_path])

  const registeredWard = useMemo(
    () => wards.find((w) => w.id === profile.ward_id) ?? null,
    [profile.ward_id, wards],
  )

  const isWardLocked = Boolean(profile.ward_verified && profile.ward_id)

  async function handleAvatarUpload(file: File | undefined) {
    if (!file) return
    setAvatarError(null)
    const validation = avatarFileSchema.safeParse(file)
    if (!validation.success) {
      setAvatarError(
        validation.error.issues[0]?.message ?? 'Invalid profile photograph selected.',
      )
      return
    }
    setAvatarBusy(true)
    try {
      const path = await uploadCitizenAvatar(userId, file)
      const signed = await getCitizenAvatarSignedUrl(path)
      setAvatarUrl(signed)
      refreshProfile()
      onSaved()
    } catch (err) {
      setAvatarError(getFriendlyAuthError(err))
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleVerifyWardWithGps() {
    setGpsLoading(true)
    setGpsNote(null)
    setRequestError(null)
    try {
      const pos = await getCurrentDevicePosition()
      setGpsPosition(pos)

      if (!getValues('address').trim()) {
        try {
          const street = await reverseGeocodeCoordinates(pos.latitude, pos.longitude)
          setValue('address', street.slice(0, 480), { shouldValidate: true })
        } catch {
          // Optional address lookup
        }
      }

      let matchedWardId: string | null = null
      let matchedLabel = ''
      const localMatch = detectWardLocally(pos.latitude, pos.longitude, wards)
      if (localMatch) {
        matchedWardId = localMatch.ward.id
        matchedLabel = `Ward ${localMatch.ward.ward_number} · ${localMatch.ward.ward_name}`
      } else {
        const dbMatch = await detectWardFromCoordinates(pos.latitude, pos.longitude)
        if (dbMatch) {
          matchedWardId = dbMatch.ward_id
          matchedLabel = `Ward ${dbMatch.ward_number} · ${dbMatch.ward_name}`
        }
      }

      if (!matchedWardId) {
        setGpsMatchedWardId(null)
        setGpsNote(
          `GPS captured (${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}, ±${pos.accuracyMeters} m), but no active ward boundary covers this spot. Ask an administrator to verify your ward if needed.`,
        )
        return
      }

      setGpsMatchedWardId(matchedWardId)
      setValue('wardId', matchedWardId, { shouldValidate: true })
      await setCitizenResidentialWard(matchedWardId, {
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyMeters: pos.accuracyMeters,
      })
      refreshProfile()
      setGpsNote(
        `GPS verified residential ward: ${matchedLabel} (±${pos.accuracyMeters} m).`,
      )
      onSaved()
    } catch (err) {
      setRequestError(getFriendlyWorkflowError(err))
    } finally {
      setGpsLoading(false)
    }
  }

  const onSubmit = handleSubmit(async (values) => {
    setRequestError(null)
    setSaved(false)
    try {
      if (values.wardId && values.wardId !== profile.ward_id) {
        const decision = evaluateCitizenWardChange({
          currentWardId: profile.ward_id,
          wardVerified: Boolean(profile.ward_verified),
          targetWardId: values.wardId,
          gpsMatchedWardId,
        })
        if (!decision.allowed) {
          setRequestError(decision.reason ?? 'Ward update is locked.')
          return
        }
      }

      const updatedProfile = await updateCitizenProfile({
        userId,
        fullName: values.fullName.trim(),
        phone: values.phone.trim(),
        address: values.address.trim(),
      })

      if (values.wardId && values.wardId !== profile.ward_id) {
        await setCitizenResidentialWard(
          values.wardId,
          gpsPosition
            ? {
                latitude: gpsPosition.latitude,
                longitude: gpsPosition.longitude,
                accuracyMeters: gpsPosition.accuracyMeters,
              }
            : undefined,
        )
      }

      reset({
        fullName: updatedProfile.full_name ?? '',
        phone: updatedProfile.phone ?? '',
        address: updatedProfile.address ?? '',
        wardId: values.wardId || updatedProfile.ward_id || '',
      })
      refreshProfile()
      setSaved(true)
      onSaved()
    } catch (error) {
      setRequestError(getFriendlyWorkflowError(error))
    }
  })

  const onPasswordSubmit = passwordForm.handleSubmit(async ({ password }) => {
    setPasswordError(null)
    setPasswordSaved(false)
    try {
      await updatePassword(password)
      passwordForm.reset({ password: '', confirmPassword: '' })
      setPasswordSaved(true)
    } catch (error) {
      setPasswordError(getFriendlyAuthError(error))
    }
  })

  return (
    <div className="grid gap-6">
      <Card className="grid gap-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="border-line bg-abyss text-neon flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border">
            {avatarUrl ? (
              <img
                alt="Your profile photograph"
                className="size-full object-cover"
                src={avatarUrl}
              />
            ) : (
              <UserRound aria-hidden="true" size={30} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-ink text-xl font-semibold">
                {profile.full_name ?? 'Citizen Account'}
              </h2>
              <StatusBadge dot tone={profile.ward_verified ? 'success' : 'warning'}>
                {profile.ward_verified ? 'Ward Verified' : 'Ward Pending Verification'}
              </StatusBadge>
            </div>
            <p className="text-muted mt-1 text-xs">{profile.email}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="border-line-bright bg-panel-raised text-ink hover:border-neon/50 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition">
                <Camera aria-hidden="true" size={14} />
                {avatarBusy
                  ? 'Uploading…'
                  : avatarUrl
                    ? 'Update photograph'
                    : 'Upload photograph'}
                <input
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  className="sr-only"
                  disabled={avatarBusy}
                  onChange={(e) => void handleAvatarUpload(e.currentTarget.files?.[0])}
                  type="file"
                />
              </label>
              <span className="text-muted text-xs">
                Registered ward:{' '}
                <strong className="text-ink">
                  {registeredWard
                    ? `Ward ${registeredWard.ward_number} · ${registeredWard.ward_name}`
                    : profile.ward_id
                      ? 'Assigned'
                      : 'Not selected'}
                </strong>
              </span>
            </div>
            {avatarError && (
              <p className="text-danger mt-2 text-xs" role="alert">
                {avatarError}
              </p>
            )}
          </div>
        </div>

        <div className="border-line bg-abyss grid gap-3 rounded-xl border p-4 text-xs sm:grid-cols-4">
          <div>
            <span className="text-muted block">Account role</span>
            <span className="text-ink mt-0.5 block font-semibold capitalize">
              {profile.role}
            </span>
          </div>
          <div>
            <span className="text-muted block">Account status</span>
            <span className="text-neon mt-0.5 block font-semibold capitalize">
              {profile.account_status}
            </span>
          </div>
          <div>
            <span className="text-muted block">Member since</span>
            <span className="text-ink mt-0.5 block font-semibold">
              {formatDashboardDate(profile.created_at ?? '')}
            </span>
          </div>
          <div>
            <span className="text-muted block">Home GPS status</span>
            <span className="text-ink mt-0.5 block font-semibold">
              {profile.home_latitude != null && profile.home_longitude != null
                ? `${profile.home_latitude.toFixed(4)}, ${profile.home_longitude.toFixed(4)}`
                : 'Not stored'}
            </span>
          </div>
        </div>
      </Card>

      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {requestError && <ErrorState description={requestError} />}
        {saved && (
          <p
            className="border-neon/25 bg-neon/10 text-neon rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            Your profile and residential details were updated.
          </p>
        )}
        <Card className="grid gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">PERSONAL &amp; WARD DETAILS</p>
              <h3 className="font-display text-ink mt-2 text-lg font-semibold">
                Update contact details and residential ward
              </h3>
            </div>
            <Button
              leadingIcon={<LocateFixed aria-hidden="true" size={15} />}
              loading={gpsLoading}
              onClick={() => void handleVerifyWardWithGps()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Verify Ward via GPS
            </Button>
          </div>

          {gpsNote && (
            <p
              className="border-neon/25 bg-abyss text-mist rounded-xl border px-3.5 py-2.5 text-xs"
              role="status"
            >
              {gpsNote}
            </p>
          )}

          <TextField autoComplete="email" label="Email" readOnly value={profile.email} />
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
              label="Mobile number"
              maxLength={32}
              required
              type="tel"
              {...register('phone')}
            />
          </div>
          <TextField
            autoComplete="street-address"
            error={errors.address?.message}
            label="Residential address"
            maxLength={500}
            required
            {...register('address')}
          />
          <SelectField
            disabled={wards.length === 0 || isWardLocked}
            error={errors.wardId?.message}
            hint={
              isWardLocked
                ? 'Your residential ward is verified and locked against manual edits. Contact a Ward Admin or Super Admin if you relocated, or use live GPS boundary verification.'
                : 'Select your residential ward or verify automatically using device GPS above.'
            }
            label="Residential ward"
            options={[
              { label: 'Select residential ward', value: '' },
              ...wards.map((w) => ({
                label: `Ward ${w.ward_number} · ${w.ward_name}`,
                value: w.id,
              })),
            ]}
            {...register('wardId')}
          />
          {wardError && (
            <p className="text-danger text-xs" role="alert">
              {wardError}
            </p>
          )}
          <div>
            <Button loading={isSubmitting} type="submit">
              Save profile changes
            </Button>
          </div>
        </Card>
      </form>

      <form className="grid gap-4" noValidate onSubmit={onPasswordSubmit}>
        <Card className="grid gap-4">
          <div className="flex items-center gap-2">
            <KeyRound aria-hidden="true" className="text-neon" size={18} />
            <div>
              <h3 className="font-display text-ink text-lg font-semibold">
                Change account password
              </h3>
              <p className="text-muted text-xs">
                Update your Supabase authentication password directly from your signed-in
                session.
              </p>
            </div>
          </div>

          {passwordError && <ErrorState description={passwordError} />}
          {passwordSaved && (
            <p
              className="border-neon/25 bg-neon/10 text-neon rounded-xl border px-4 py-3 text-sm"
              role="status"
            >
              Your password has been changed successfully.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              autoComplete="new-password"
              error={passwordForm.formState.errors.password?.message}
              label="New password"
              maxLength={72}
              placeholder="At least 8 characters"
              required
              type="password"
              {...passwordForm.register('password')}
            />
            <TextField
              autoComplete="new-password"
              error={passwordForm.formState.errors.confirmPassword?.message}
              label="Confirm new password"
              maxLength={72}
              placeholder="Repeat new password"
              required
              type="password"
              {...passwordForm.register('confirmPassword')}
            />
          </div>

          <div>
            <Button
              loading={passwordForm.formState.isSubmitting}
              type="submit"
              variant="secondary"
            >
              Update password
            </Button>
          </div>
        </Card>
      </form>

      <Card className="border-line bg-abyss/60 flex items-start gap-3 p-4 text-xs">
        <Lock aria-hidden="true" className="text-neon mt-0.5 shrink-0" size={16} />
        <div className="text-mist leading-5">
          <strong className="text-ink flex items-center gap-1">
            <ShieldCheck aria-hidden="true" size={13} /> Citizen Privacy Guarantee
          </strong>
          Your email, phone, address, home GPS coordinates, and profile photograph are
          protected by PostgreSQL Row Level Security and private storage URLs. Citizens
          cannot inspect other citizens&apos; private profile records.
        </div>
      </Card>
    </div>
  )
}

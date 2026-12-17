import { zodResolver } from '@hookform/resolvers/zod'
import { Camera, Eye, EyeOff, LocateFixed, ShieldCheck, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import type { z } from 'zod'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthPageShell } from '../../components/auth/AuthPageShell.tsx'
import { Button } from '../../components/ui/Button.tsx'
import { SelectField } from '../../components/ui/SelectField.tsx'
import { StatusBadge } from '../../components/ui/StatusBadge.tsx'
import { TextField } from '../../components/ui/TextField.tsx'
import { useAuth } from '../../context/useAuth.ts'
import { getFriendlyAuthError } from '../../services/authErrors.ts'
import {
  getDashboardPath,
  getOwnProfile,
  signUpWithPassword,
} from '../../services/authService.ts'
import {
  detectWardFromCoordinates,
  listPublicWards,
  uploadCitizenAvatar,
} from '../../services/citizenService.ts'
import {
  getCurrentDevicePosition,
  reverseGeocodeCoordinates,
  type DeviceGpsPosition,
} from '../../services/gpsService.ts'
import type { WardRecord } from '../../types/waste.ts'
import {
  avatarFileSchema,
  citizenRegistrationSchema,
} from '../../utils/citizenProfileRules.ts'
import { detectWardLocally } from '../../utils/geoWard.ts'

type RegistrationValues = z.infer<typeof citizenRegistrationSchema>

export function RegisterPage() {
  const [requestError, setRequestError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [wards, setWards] = useState<WardRecord[]>([])
  const [wardsLoaded, setWardsLoaded] = useState(false)

  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null)
  const [avatarError, setAvatarError] = useState<string | null>(null)

  const [gpsPosition, setGpsPosition] = useState<DeviceGpsPosition | null>(null)
  const [gpsLoading, setGpsLoading] = useState(false)
  const [gpsStatus, setGpsStatus] = useState<string | null>(null)

  const navigate = useNavigate()
  const { session, profile, profileLoading } = useAuth()

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<RegistrationValues>({
    resolver: zodResolver(citizenRegistrationSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      wardId: '',
      address: '',
      password: '',
      confirmPassword: '',
    },
  })

  useEffect(() => {
    let active = true
    void listPublicWards()
      .then((availableWards) => {
        if (active) setWards(availableWards)
      })
      .catch(() => {
        // Allow registration form rendering before local env configuration
      })
      .finally(() => {
        if (active) setWardsLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl) {
        URL.revokeObjectURL(avatarPreviewUrl)
      }
    }
  }, [avatarPreviewUrl])

  useEffect(() => {
    if (session && profile && !profileLoading && profile.account_status === 'active') {
      navigate(getDashboardPath(profile.role), { replace: true })
    }
  }, [navigate, profile, profileLoading, session])

  async function handleGpsWardVerification() {
    setGpsLoading(true)
    setGpsStatus(null)
    try {
      const pos = await getCurrentDevicePosition()
      setGpsPosition(pos)

      if (!getValues('address').trim()) {
        try {
          const geocoded = await reverseGeocodeCoordinates(pos.latitude, pos.longitude)
          setValue('address', geocoded.slice(0, 480), { shouldValidate: true })
        } catch {
          // Optional reverse geocoding failure does not block GPS verification
        }
      }

      const localMatch = detectWardLocally(pos.latitude, pos.longitude, wards)
      if (localMatch) {
        setValue('wardId', localMatch.ward.id, { shouldValidate: true })
        setGpsStatus(
          `GPS (${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}, ±${pos.accuracyMeters} m) verified Ward ${localMatch.ward.ward_number} · ${localMatch.ward.ward_name}.`,
        )
        return
      }

      try {
        const dbMatch = await detectWardFromCoordinates(pos.latitude, pos.longitude)
        if (dbMatch) {
          setValue('wardId', dbMatch.ward_id, { shouldValidate: true })
          setGpsStatus(
            `GPS (${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}, ±${pos.accuracyMeters} m) verified Ward ${dbMatch.ward_number} · ${dbMatch.ward_name}.`,
          )
          return
        }
      } catch {
        // Fallback note below when boundaries aren't configured yet
      }

      setGpsStatus(
        `GPS captured (${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}, ±${pos.accuracyMeters} m). No boundary polygon matched here — select your residential ward manually below.`,
      )
    } catch (error) {
      setGpsStatus(getFriendlyAuthError(error))
    } finally {
      setGpsLoading(false)
    }
  }

  function handleAvatarSelected(file: File | undefined) {
    setAvatarError(null)
    if (!file) {
      setAvatarFile(null)
      setAvatarPreviewUrl(null)
      return
    }
    const check = avatarFileSchema.safeParse(file)
    if (!check.success) {
      setAvatarError(
        check.error.issues[0]?.message ?? 'Invalid profile photograph selected.',
      )
      return
    }
    setAvatarFile(file)
    setAvatarPreviewUrl(URL.createObjectURL(file))
  }

  const onSubmit = handleSubmit(async (values) => {
    setRequestError(null)
    setSuccessMessage(null)

    if (wards.length > 0 && !values.wardId) {
      setError('wardId', { message: 'Select your residential ward.' })
      return
    }

    try {
      const result = await signUpWithPassword({
        fullName: values.fullName.trim(),
        email: values.email.trim().toLowerCase(),
        phone: values.phone.trim(),
        password: values.password,
        address: values.address.trim(),
        wardId: values.wardId || null,
        homeLatitude: gpsPosition?.latitude ?? null,
        homeLongitude: gpsPosition?.longitude ?? null,
        homeAccuracyMeters: gpsPosition?.accuracyMeters ?? null,
      })

      if (!result.session || !result.user) {
        setSuccessMessage(
          avatarFile
            ? 'Account created. Verify your email via the link sent to your inbox, then sign in to upload your profile photograph and finish setup.'
            : 'Account details received. Check your email for a verification link before signing in.',
        )
        return
      }

      if (avatarFile) {
        try {
          await uploadCitizenAvatar(result.user.id, avatarFile)
        } catch {
          // Non-fatal: citizen can re-upload inside Profile after login
        }
      }

      const userProfile = await getOwnProfile(result.user.id)
      if (userProfile.role !== 'citizen') {
        throw new Error('Your new account could not be verified as a citizen account.')
      }
      navigate(getDashboardPath('citizen'), { replace: true })
    } catch (error) {
      setRequestError(getFriendlyAuthError(error, 'register'))
    }
  })

  return (
    <AuthPageShell
      description="Create a Citizen account, optionally verify your residential ward with device GPS and upload a profile photo, and track waste reports."
      eyebrow="CITIZEN REGISTRATION"
      title="Create your citizen account"
    >
      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {requestError && <AuthMessage>{requestError}</AuthMessage>}
        {successMessage && <AuthMessage tone="success">{successMessage}</AuthMessage>}

        <div className="border-line bg-abyss/70 flex flex-wrap items-center gap-4 rounded-2xl border p-4">
          <div className="border-line bg-panel text-neon flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border">
            {avatarPreviewUrl ? (
              <img
                alt="Selected profile avatar preview"
                className="size-full object-cover"
                src={avatarPreviewUrl}
              />
            ) : (
              <Camera aria-hidden="true" size={22} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-ink text-sm font-medium">Profile photograph (optional)</p>
            <p className="text-muted mt-0.5 text-xs">
              JPEG, PNG, WebP, HEIC, or HEIF up to 5 MiB. Stored privately for your
              account only.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <label className="border-line-bright bg-panel text-ink hover:border-neon/50 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition">
                <Camera aria-hidden="true" size={14} />
                {avatarFile ? 'Change photo' : 'Upload photo'}
                <input
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  className="sr-only"
                  onChange={(e) => handleAvatarSelected(e.currentTarget.files?.[0])}
                  type="file"
                />
              </label>
              {avatarFile && (
                <Button
                  leadingIcon={<X aria-hidden="true" size={13} />}
                  onClick={() => handleAvatarSelected(undefined)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Remove
                </Button>
              )}
            </div>
            {avatarError && (
              <p className="text-danger mt-1.5 text-xs" role="alert">
                {avatarError}
              </p>
            )}
          </div>
        </div>

        <TextField
          autoComplete="name"
          error={errors.fullName?.message}
          label="Full name"
          maxLength={160}
          placeholder="Your full name"
          required
          {...register('fullName')}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            autoComplete="email"
            error={errors.email?.message}
            label="Email"
            maxLength={320}
            placeholder="you@example.com"
            required
            type="email"
            {...register('email')}
          />
          <TextField
            autoComplete="tel"
            error={errors.phone?.message}
            label="Mobile number"
            maxLength={32}
            placeholder="+91 98765 43210"
            required
            type="tel"
            {...register('phone')}
          />
        </div>

        <div className="border-line bg-abyss/70 grid gap-3 rounded-2xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-ink text-sm font-medium">
                GPS ward verification (optional)
              </p>
              <p className="text-muted mt-0.5 text-xs">
                Verify your residential ward from your device&apos;s live GPS boundary and
                prefill street address.
              </p>
            </div>
            <Button
              leadingIcon={<LocateFixed aria-hidden="true" size={15} />}
              loading={gpsLoading}
              onClick={() => void handleGpsWardVerification()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Verify with GPS
            </Button>
          </div>
          {gpsPosition && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusBadge dot tone="success">
                GPS captured (±{gpsPosition.accuracyMeters} m)
              </StatusBadge>
              <span className="text-mist font-mono">
                {gpsPosition.latitude.toFixed(5)}, {gpsPosition.longitude.toFixed(5)}
              </span>
            </div>
          )}
          {gpsStatus && (
            <p className="text-mist text-xs leading-5" role="status">
              {gpsStatus}
            </p>
          )}
        </div>

        <SelectField
          error={errors.wardId?.message}
          hint={
            wardsLoaded && wards.length === 0
              ? 'No active wards have been configured yet; an administrator can verify your ward later.'
              : 'Verified automatically if your GPS matches an active boundary; otherwise confirmed by an administrator.'
          }
          label="Residential ward"
          options={wards.map((ward) => ({
            label: `Ward ${ward.ward_number} · ${ward.ward_name}`,
            value: ward.id,
          }))}
          placeholder={
            wardsLoaded
              ? wards.length > 0
                ? 'Select your residential ward'
                : 'No active wards configured yet'
              : 'Loading active wards…'
          }
          required={wards.length > 0}
          {...register('wardId')}
          disabled={!wardsLoaded || wards.length === 0}
        />
        <TextField
          autoComplete="street-address"
          error={errors.address?.message}
          label="Residential address"
          maxLength={500}
          placeholder="House/flat, street address, and locality"
          required
          {...register('address')}
        />
        <div className="relative">
          <TextField
            autoComplete="new-password"
            className="pr-12"
            error={errors.password?.message}
            label="Password"
            maxLength={72}
            placeholder="At least 8 characters"
            required
            type={passwordVisible ? 'text' : 'password'}
            {...register('password')}
          />
          <button
            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
            className="text-muted hover:text-ink absolute top-9 right-3 flex size-7 items-center justify-center"
            onClick={() => setPasswordVisible((visible) => !visible)}
            type="button"
          >
            {passwordVisible ? (
              <EyeOff aria-hidden="true" size={17} />
            ) : (
              <Eye aria-hidden="true" size={17} />
            )}
          </button>
        </div>
        <TextField
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          label="Confirm password"
          placeholder="Enter your password again"
          required
          type={passwordVisible ? 'text' : 'password'}
          {...register('confirmPassword')}
        />
        <AuthMessage tone="info">
          Public registration creates Citizen accounts strictly scoped to your own private
          records. Field Worker and Ward Admin roles cannot be requested here.
        </AuthMessage>
        <Button className="w-full" loading={isSubmitting} type="submit">
          Create citizen account
        </Button>
        <p className="text-muted flex items-center justify-center gap-1.5 text-center text-xs">
          <ShieldCheck aria-hidden="true" size={14} />
          Already registered?{' '}
          <Link className="text-neon hover:text-ink font-medium" to="/login/citizen">
            Sign in to Citizen Portal
          </Link>
        </p>
      </form>
    </AuthPageShell>
  )
}

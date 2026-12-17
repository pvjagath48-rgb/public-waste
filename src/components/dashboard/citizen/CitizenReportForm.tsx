import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  LocateFixed,
  MapPin,
  Paperclip,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import type { UserProfile } from '../../../services/authService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import {
  classifyWasteComplaint,
  suggestComplaintPriority,
} from '../../../services/aiClassificationService.ts'
import {
  checkDuplicateComplaints,
  createCitizenComplaint,
  detectWardFromCoordinates,
  getActiveWasteCategories,
  listPublicWards,
  lookupQrBin,
  MAX_EVIDENCE_IMAGE_BYTES,
  MAX_EVIDENCE_IMAGES,
  type ComplaintRecord,
  type WasteCategory,
} from '../../../services/citizenService.ts'
import {
  assessGpsAccuracy,
  getCurrentDevicePosition,
  getLocationPermissionState,
  isSecureLocationOrigin,
  reverseGeocodeCoordinates,
  subscribeLocationPermissionChanges,
  type GpsPermissionState,
} from '../../../services/gpsService.ts'
import type {
  AiWasteClassification,
  DuplicateComplaintCandidate,
  SmartBinRecord,
  WardMatchMethod,
  WardRecord,
} from '../../../types/waste.ts'
import { detectWardLocally } from '../../../utils/geoWard.ts'
import {
  ALLOWED_COMPLAINT_IMAGE_TYPES,
  COMPLAINT_PRIORITY_OPTIONS,
  complaintFormFieldsSchema,
  mergeSelectedComplaintImages,
} from '../../../utils/complaintReportingRules.ts'
import { LocalImagePreviews } from '../../common/LocalImagePreviews.tsx'
import { LocationPickerMap } from '../../maps/LocationMaps.tsx'

const QrScannerModal = lazy(async () => {
  const mod = await import('../../common/QrScannerModal.tsx')
  return { default: mod.QrScannerModal }
})
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'

const imageSchema = z
  .instanceof(File)
  .refine(
    (file) => file.size <= MAX_EVIDENCE_IMAGE_BYTES,
    'Each image must be 10 MiB or smaller.',
  )
  .refine(
    (file) => ALLOWED_COMPLAINT_IMAGE_TYPES.has(file.type),
    'Use a JPEG, PNG, WebP, HEIC, or HEIF image.',
  )

const reportSchema = complaintFormFieldsSchema.extend({
  images: z
    .array(imageSchema)
    .max(MAX_EVIDENCE_IMAGES, `Choose up to ${MAX_EVIDENCE_IMAGES} images.`),
})

type ReportValues = z.infer<typeof reportSchema>

function currentLocalDateTimeInput(): string {
  const now = new Date()
  const tzOffsetMs = now.getTimezoneOffset() * 60000
  return new Date(now.getTime() - tzOffsetMs).toISOString().slice(0, 16)
}

interface CitizenReportFormProps {
  userId: string
  profile: UserProfile
  initialBinCode?: string | null
  onSubmitted: (complaint: ComplaintRecord, imageWarnings: string[]) => void
  onEditProfile: () => void
}

export function CitizenReportForm({
  userId,
  profile,
  initialBinCode,
  onSubmitted,
  onEditProfile,
}: CitizenReportFormProps) {
  const [categories, setCategories] = useState<WasteCategory[]>([])
  const [wards, setWards] = useState<WardRecord[]>([])
  const [categoryLoading, setCategoryLoading] = useState(true)
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const [categoryRevision, setCategoryRevision] = useState(0)

  const [permissionState, setPermissionState] = useState<GpsPermissionState>('prompt')
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null)
  const [capturedAt, setCapturedAt] = useState<string | null>(null)
  const [wardMatchMethod, setWardMatchMethod] = useState<WardMatchMethod>(
    profile.ward_id ? 'profile_default' : 'manual',
  )
  const [wardDetectionNote, setWardDetectionNote] = useState<string | null>(null)
  const [locationMessage, setLocationMessage] = useState<string | null>(null)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [locationLoading, setLocationLoading] = useState(false)
  const [geocodingLoading, setGeocodingLoading] = useState(false)
  const secureLocationOrigin = isSecureLocationOrigin()

  const [selectedImages, setSelectedImages] = useState<File[]>([])
  const [imageNotice, setImageNotice] = useState<string | null>(null)
  const [qrModalOpen, setQrModalOpen] = useState(false)
  const [linkedBin, setLinkedBin] = useState<SmartBinRecord | null>(null)
  const [qrStatus, setQrStatus] = useState<string | null>(null)

  const [aiLoading, setAiLoading] = useState(false)
  const [aiResult, setAiResult] = useState<AiWasteClassification | null>(null)

  const [duplicates, setDuplicates] = useState<DuplicateComplaintCandidate[]>([])
  const [duplicateChecked, setDuplicateChecked] = useState(false)
  const [duplicateOfId, setDuplicateOfId] = useState<string | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)

  const {
    control,
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ReportValues>({
    resolver: zodResolver(reportSchema),
    defaultValues: {
      title: '',
      categoryId: '',
      wardId: profile.ward_id ?? '',
      priority: 'normal',
      incidentAt: currentLocalDateTimeInput(),
      description: '',
      address: profile.address ?? '',
      latitude: null,
      longitude: null,
      images: [],
    },
  })

  const selectedLatitude = useWatch({ control, name: 'latitude' })
  const selectedLongitude = useWatch({ control, name: 'longitude' })
  const selectedWardId = useWatch({ control, name: 'wardId' })
  const selectedCategoryId = useWatch({ control, name: 'categoryId' })

  useEffect(() => {
    void getLocationPermissionState().then(setPermissionState)
    return subscribeLocationPermissionChanges(setPermissionState)
  }, [])

  useEffect(() => {
    let active = true
    void Promise.all([getActiveWasteCategories(), listPublicWards()])
      .then(([availableCategories, availableWards]) => {
        if (!active) return
        setCategories(availableCategories)
        setWards(availableWards)
        if (!getValues('wardId') && profile.ward_id) {
          setValue('wardId', profile.ward_id)
        }
      })
      .catch((error: unknown) => {
        if (active) setCategoryError(getFriendlyAuthError(error))
      })
      .finally(() => {
        if (active) setCategoryLoading(false)
      })
    return () => {
      active = false
    }
  }, [categoryRevision, getValues, profile.ward_id, setValue])

  const resolveCoordinatesMetadata = useCallback(
    async (latitude: number, longitude: number, autoFillAddress: boolean) => {
      // 1. Ward detection (client polygon/radius + server RPC)
      let matched = false
      const localMatch = detectWardLocally(latitude, longitude, wards)
      if (localMatch) {
        setValue('wardId', localMatch.ward.id, { shouldValidate: true })
        setWardMatchMethod('gps_boundary')
        setWardDetectionNote(
          `Auto-matched to Ward ${localMatch.ward.ward_number} · ${localMatch.ward.ward_name} (${localMatch.method} boundary).`,
        )
        matched = true
      } else {
        try {
          const remoteMatch = await detectWardFromCoordinates(latitude, longitude)
          if (remoteMatch) {
            setValue('wardId', remoteMatch.ward_id, { shouldValidate: true })
            setWardMatchMethod('gps_boundary')
            setWardDetectionNote(
              `Auto-matched to Ward ${remoteMatch.ward_number} · ${remoteMatch.ward_name} via database GIS.`,
            )
            matched = true
          }
        } catch {
          // ignore RPC fallback
        }
      }

      if (!matched) {
        setWardMatchMethod('manual')
        setWardDetectionNote(
          'No configured ward polygon matched these coordinates. Please verify the ward manually below.',
        )
      }

      // 2. Duplicate check within 150m
      try {
        const nearby = await checkDuplicateComplaints({
          latitude,
          longitude,
          wardId: getValues('wardId') || null,
          categoryId: getValues('categoryId') || null,
        })
        setDuplicates(nearby)
        setDuplicateChecked(true)
      } catch {
        setDuplicateChecked(false)
      }

      // 3. Reverse geocode via OpenStreetMap Nominatim when requested
      if (autoFillAddress) {
        setGeocodingLoading(true)
        try {
          const resolvedAddress = await reverseGeocodeCoordinates(latitude, longitude)
          setValue('address', resolvedAddress.slice(0, 500), { shouldValidate: true })
        } catch {
          // Keep existing address cleanly if reverse geocoding unavailable
        } finally {
          setGeocodingLoading(false)
        }
      }
    },
    [getValues, setValue, wards],
  )

  const applyLinkedBin = useCallback(
    (bin: SmartBinRecord | null, codeQueried: string) => {
      if (!bin) {
        setQrStatus(`No active QR bin matched "${codeQueried}".`)
        setLinkedBin(null)
        return
      }
      setLinkedBin(bin)
      setValue('wardId', bin.ward_id, { shouldValidate: true })
      setWardMatchMethod('qr_bin')
      setWardDetectionNote(
        `Matched via QR bin ${bin.bin_code} (Ward ${bin.ward_number ?? ''} · ${bin.ward_name ?? ''}).`,
      )
      if (bin.latitude !== null && bin.longitude !== null) {
        setValue('latitude', bin.latitude, { shouldValidate: true })
        setValue('longitude', bin.longitude, { shouldValidate: true })
        setAccuracyMeters(null)
        setLocationMessage(`Loaded coordinates from QR bin ${bin.bin_code}.`)
      }
      if (!getValues('address').trim() || getValues('address') === profile.address) {
        setValue('address', `${bin.location_name} (Bin ${bin.bin_code})`, {
          shouldValidate: true,
        })
      }
      if (!getValues('title').trim()) {
        setValue('title', `Overflow / cleanup needed at ${bin.bin_code}`, {
          shouldValidate: true,
        })
      }
      setQrStatus(`Linked QR bin ${bin.bin_code} · ${bin.location_name}`)
    },
    [getValues, profile.address, setValue],
  )

  const handleBinLookup = useCallback(
    async (binCodeOrToken: string) => {
      setQrStatus('Looking up garbage bin in Supabase…')
      try {
        const bin = await lookupQrBin(binCodeOrToken)
        applyLinkedBin(bin, binCodeOrToken)
      } catch (err) {
        setQrStatus(getFriendlyAuthError(err))
      }
    },
    [applyLinkedBin],
  )

  useEffect(() => {
    if (!initialBinCode) return
    let active = true
    void lookupQrBin(initialBinCode)
      .then((bin) => {
        if (active) applyLinkedBin(bin, initialBinCode)
      })
      .catch((err: unknown) => {
        if (active) setQrStatus(getFriendlyAuthError(err))
      })
    return () => {
      active = false
    }
  }, [applyLinkedBin, initialBinCode])

  async function captureDeviceGps() {
    setLocationMessage(null)
    setLocationError(null)
    setLocationLoading(true)
    try {
      const pos = await getCurrentDevicePosition()
      setPermissionState('granted')
      setValue('latitude', pos.latitude, { shouldValidate: true })
      setValue('longitude', pos.longitude, { shouldValidate: true })
      setAccuracyMeters(pos.accuracyMeters)
      setCapturedAt(pos.timestamp)
      setLocationMessage(
        `GPS captured: ${pos.latitude.toFixed(6)}, ${pos.longitude.toFixed(6)} (±${pos.accuracyMeters} m)`,
      )
      await resolveCoordinatesMetadata(pos.latitude, pos.longitude, true)
    } catch (error) {
      setPermissionState(await getLocationPermissionState())
      setLocationError(error instanceof Error ? error.message : 'GPS unavailable.')
    } finally {
      setLocationLoading(false)
    }
  }

  async function handleReverseGeocode() {
    if (selectedLatitude === null || selectedLongitude === null) return
    setLocationError(null)
    setGeocodingLoading(true)
    try {
      const addr = await reverseGeocodeCoordinates(selectedLatitude, selectedLongitude)
      setValue('address', addr.slice(0, 500), { shouldValidate: true })
      setLocationMessage('Address updated from OpenStreetMap reverse geocoding.')
    } catch (error) {
      setLocationError(
        error instanceof Error ? error.message : 'Reverse geocoding failed.',
      )
    } finally {
      setGeocodingLoading(false)
    }
  }

  async function runAiClassification() {
    setAiLoading(true)
    try {
      const result = await classifyWasteComplaint({
        title: getValues('title'),
        description: getValues('description'),
        imageFile: selectedImages[0] ?? null,
        availableCategories: categories.map((c) => c.name),
      })
      const prioritySuggestion = suggestComplaintPriority({
        wasteType: result.suggestedCategory,
        environmentalRisk: result.tags.join(' '),
        description: getValues('description'),
        hasMappedLocation: selectedLatitude !== null && selectedLongitude !== null,
        similarReportCount: duplicates.length,
        complaintAgeHours: 0,
      })
      const priorityRank = { low: 0, normal: 1, high: 2, urgent: 3 }
      const suggestedPriority =
        priorityRank[prioritySuggestion.suggestedPriority] >
        priorityRank[result.suggestedPriority]
          ? prioritySuggestion.suggestedPriority
          : result.suggestedPriority
      setAiResult({
        ...result,
        suggestedPriority,
        notes: `${result.notes} Priority factors: ${prioritySuggestion.reasons.join(', ') || 'no additional risk signals'}.`,
      })
      const matchedCat = categories.find(
        (c) => c.name.toLowerCase() === result.suggestedCategory.toLowerCase(),
      )
      if (matchedCat && !selectedCategoryId) {
        setValue('categoryId', matchedCat.id, { shouldValidate: true })
      }
    } finally {
      setAiLoading(false)
    }
  }

  async function manualDuplicateCheck() {
    if (selectedLatitude === null || selectedLongitude === null) {
      setLocationMessage('Capture GPS or pick a map location first to check duplicates.')
      return
    }
    try {
      const nearby = await checkDuplicateComplaints({
        latitude: selectedLatitude,
        longitude: selectedLongitude,
        wardId: selectedWardId || null,
        categoryId: selectedCategoryId || null,
        title: getValues('title'),
        description: getValues('description'),
        incidentAt: getValues('incidentAt') || null,
      })
      setDuplicates(nearby)
      setDuplicateChecked(true)
    } catch (err) {
      setRequestError(getFriendlyAuthError(err))
    }
  }

  const defaultMapCenter = useMemo<[number, number] | null>(() => {
    const activeWard = wards.find((w) => w.id === selectedWardId)
    if (activeWard && activeWard.center_lat !== null && activeWard.center_lng !== null) {
      return [activeWard.center_lat, activeWard.center_lng]
    }
    return null
  }, [selectedWardId, wards])

  const onSubmit = handleSubmit(async (values) => {
    setRequestError(null)
    if (!profile.phone) {
      setRequestError(
        'Add a contact phone number to your profile before submitting a report.',
      )
      return
    }

    try {
      const isPwa =
        typeof window !== 'undefined' &&
        window.matchMedia('(display-mode: standalone)').matches
      const { complaint, imageWarnings } = await createCitizenComplaint({
        citizenId: userId,
        categoryId: values.categoryId,
        wardId: values.wardId,
        title: values.title.trim(),
        description: values.description.trim(),
        address: values.address.trim(),
        priority: values.priority,
        incidentAt: values.incidentAt,
        latitude: values.latitude,
        longitude: values.longitude,
        locationAccuracyM: accuracyMeters,
        wardMatchMethod,
        aiSuggestedCategory: aiResult?.suggestedCategory ?? null,
        aiConfidence: aiResult?.confidence ?? null,
        aiWasteTags: aiResult?.tags ?? null,
        duplicateOfComplaintId: duplicateOfId,
        qrBinId: linkedBin?.id ?? null,
        sourceChannel: linkedBin ? 'qr' : isPwa ? 'pwa' : 'web',
        images: values.images,
      })
      onSubmitted(complaint, imageWarnings)
    } catch (error) {
      setRequestError(getFriendlyAuthError(error))
    }
  })

  if (categoryError) {
    return (
      <ErrorState
        description={categoryError}
        onRetry={() => {
          setCategoryError(null)
          setCategoryLoading(true)
          setCategoryRevision((revision) => revision + 1)
        }}
      />
    )
  }

  return (
    <>
      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {requestError && (
          <p
            className="border-danger/25 bg-danger/10 text-danger rounded-xl border px-4 py-3 text-sm"
            role="alert"
          >
            {requestError}
          </p>
        )}

        <Card className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">QR GARBAGE-BIN REPORTING (OPTIONAL)</p>
              <h3 className="font-display text-ink mt-1 text-base font-semibold">
                Reporting an overflowing public bin?
              </h3>
            </div>
            <Button
              leadingIcon={<QrCode aria-hidden="true" size={16} />}
              onClick={() => setQrModalOpen(true)}
              size="sm"
              variant="secondary"
            >
              Scan or enter bin QR
            </Button>
          </div>
          {qrStatus && (
            <p className="text-neon text-xs font-medium" role="status">
              {qrStatus}
            </p>
          )}
          {linkedBin && (
            <div className="border-neon/25 bg-abyss flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs">
              <div>
                <span className="text-ink font-semibold">{linkedBin.bin_code}</span> ·{' '}
                <span className="text-mist">{linkedBin.location_name}</span>
              </div>
              <Button
                onClick={() => {
                  setLinkedBin(null)
                  setQrStatus(null)
                }}
                size="sm"
                variant="ghost"
              >
                Unlink bin
              </Button>
            </div>
          )}
        </Card>

        <Card className="grid gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">REPORT DETAILS</p>
              <h3 className="font-display text-ink mt-2 text-lg font-semibold">
                Tell us what needs attention
              </h3>
            </div>
            <Button
              disabled={categories.length === 0}
              leadingIcon={<Sparkles aria-hidden="true" size={15} />}
              loading={aiLoading}
              onClick={() => void runAiClassification()}
              size="sm"
              variant="secondary"
            >
              AI Classify Waste
            </Button>
          </div>

          {aiResult && (
            <div className="border-neon/25 bg-abyss rounded-xl border p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink font-semibold">
                  Suggested: {aiResult.suggestedCategory} · Priority:{' '}
                  {aiResult.suggestedPriority.toUpperCase()}
                </span>
                <StatusBadge tone="info">
                  {Math.round(aiResult.confidence * 100)}% confidence ({aiResult.method})
                </StatusBadge>
              </div>
              <p className="text-mist mt-2">
                AI material class:{' '}
                <span className="text-ink font-semibold">
                  {aiResult.classificationLabel}
                </span>
              </p>
              <p className="text-muted mt-1.5">{aiResult.notes}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {aiResult.tags.map((tag) => (
                  <span
                    className="border-line bg-panel text-mist rounded-md border px-2 py-0.5 font-mono text-[11px]"
                    key={tag}
                  >
                    #{tag}
                  </span>
                ))}
                {(() => {
                  const found = categories.find(
                    (c) =>
                      c.name.toLowerCase() === aiResult.suggestedCategory.toLowerCase(),
                  )
                  return found ? (
                    <Button
                      onClick={() => {
                        setValue('categoryId', found.id, { shouldValidate: true })
                        setValue('priority', aiResult.suggestedPriority, {
                          shouldValidate: true,
                        })
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Apply {found.name} &amp; {aiResult.suggestedPriority} priority
                    </Button>
                  ) : null
                })()}
              </div>
            </div>
          )}

          <TextField
            error={errors.title?.message}
            label="Complaint title"
            maxLength={160}
            placeholder="For example, overflowing public bin near market"
            required
            {...register('title')}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField
              error={errors.categoryId?.message}
              label="Waste category"
              options={categories.map(({ id, name }) => ({ label: name, value: id }))}
              placeholder={categoryLoading ? 'Loading categories…' : 'Choose a category'}
              required
              {...register('categoryId')}
              disabled={categoryLoading || categories.length === 0}
            />
            <SelectField
              error={errors.priority?.message}
              label="Priority"
              options={COMPLAINT_PRIORITY_OPTIONS}
              required
              {...register('priority')}
            />
            <TextField
              error={errors.incidentAt?.message}
              label="Date & time observed"
              required
              type="datetime-local"
              {...register('incidentAt')}
            />
          </div>
          <div className="grid gap-2">
            <label
              className="text-mist text-sm font-medium"
              htmlFor="complaint-description"
            >
              Description{' '}
              <span aria-hidden="true" className="text-neon ml-1">
                *
              </span>
            </label>
            <textarea
              aria-describedby={
                errors.description ? 'complaint-description-error' : undefined
              }
              aria-invalid={Boolean(errors.description)}
              className={`bg-abyss placeholder:text-muted focus:border-neon/60 focus:ring-neon/8 text-ink min-h-28 w-full resize-y rounded-xl border px-3.5 py-3 text-sm leading-6 transition outline-none focus:ring-4 ${
                errors.description ? 'border-danger/60' : 'border-line'
              }`}
              id="complaint-description"
              maxLength={5000}
              placeholder="Describe the waste type, volume, and access landmarks."
              {...register('description')}
            />
            {errors.description?.message && (
              <p className="text-danger text-xs" id="complaint-description-error">
                {errors.description.message}
              </p>
            )}
          </div>
        </Card>

        <Card className="grid gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">REAL GPS & WARD ROUTING</p>
              <h3 className="font-display text-ink mt-2 text-lg font-semibold">
                Capture incident GPS & verify ward
              </h3>
            </div>
            <StatusBadge
              tone={
                permissionState === 'granted'
                  ? 'success'
                  : permissionState === 'denied' || permissionState === 'unsupported'
                    ? 'danger'
                    : 'neutral'
              }
            >
              GPS permission: {permissionState}
            </StatusBadge>
          </div>

          {!secureLocationOrigin && (
            <p
              className="border-warning/35 bg-warning/10 text-warning rounded-xl border px-3.5 py-2.5 text-xs"
              role="alert"
            >
              Device GPS requires HTTPS in production. Serve this portal over HTTPS on
              mobile devices so geolocation permission prompts are allowed.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={permissionState === 'unsupported'}
              leadingIcon={<LocateFixed aria-hidden="true" size={16} />}
              loading={locationLoading}
              onClick={() => void captureDeviceGps()}
              size="sm"
              type="button"
            >
              Use My Current Location
            </Button>
            {selectedLatitude !== null && selectedLongitude !== null && (
              <Button
                disabled={permissionState === 'unsupported'}
                leadingIcon={<RefreshCw aria-hidden="true" size={15} />}
                loading={locationLoading}
                onClick={() => void captureDeviceGps()}
                size="sm"
                type="button"
                variant="secondary"
              >
                Refresh Location
              </Button>
            )}
            <Button
              disabled={selectedLatitude === null || selectedLongitude === null}
              loading={geocodingLoading}
              onClick={() => void handleReverseGeocode()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Reverse Geocode Address
            </Button>
            <Button
              disabled={selectedLatitude === null || selectedLongitude === null}
              leadingIcon={<Search aria-hidden="true" size={14} />}
              onClick={() => void manualDuplicateCheck()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Check Nearby Duplicates
            </Button>
          </div>

          {locationError && (
            <p className="text-danger text-xs font-medium" role="alert">
              {locationError}
            </p>
          )}
          {locationMessage && (
            <p className="text-neon text-xs font-medium" role="status">
              {locationMessage}
            </p>
          )}

          {selectedLatitude !== null && selectedLongitude !== null && (
            <div className="border-line bg-abyss grid gap-3 rounded-xl border p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-muted block">Latitude</span>
                <span className="text-ink font-mono font-semibold">
                  {selectedLatitude.toFixed(6)}
                </span>
              </div>
              <div>
                <span className="text-muted block">Longitude</span>
                <span className="text-ink font-mono font-semibold">
                  {selectedLongitude.toFixed(6)}
                </span>
              </div>
              <div>
                <span className="text-muted block">GPS accuracy</span>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-ink font-semibold">
                    {accuracyMeters !== null ? `±${accuracyMeters} m` : 'Manual map pin'}
                  </span>
                  {accuracyMeters !== null && (
                    <StatusBadge tone={assessGpsAccuracy(accuracyMeters).tone}>
                      {assessGpsAccuracy(accuracyMeters).label}
                    </StatusBadge>
                  )}
                </div>
              </div>
              <div>
                <span className="text-muted block">Captured time</span>
                <span className="text-ink font-semibold">
                  {capturedAt
                    ? new Date(capturedAt).toLocaleTimeString()
                    : 'Map selection'}
                </span>
              </div>
            </div>
          )}

          {errors.latitude?.message && (
            <p className="text-danger text-xs">{errors.latitude.message}</p>
          )}

          <LocationPickerMap
            accuracyMeters={accuracyMeters}
            defaultCenter={defaultMapCenter}
            latitude={selectedLatitude}
            longitude={selectedLongitude}
            onPick={(latitude, longitude) => {
              setLocationError(null)
              setValue('latitude', latitude, { shouldValidate: true })
              setValue('longitude', longitude, { shouldValidate: true })
              setAccuracyMeters(null)
              setCapturedAt(null)
              setLocationMessage(
                `Manual map location selected: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}. Click Reverse Geocode Address if needed.`,
              )
              void resolveCoordinatesMetadata(latitude, longitude, true)
            }}
            wards={wards}
          />

          <TextField
            autoComplete="street-address"
            error={errors.address?.message}
            label="Incident address"
            maxLength={500}
            placeholder="Street, landmark, and locality"
            required
            {...register('address')}
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField
              error={errors.wardId?.message}
              label="Assigned ward"
              options={wards.map((w) => ({
                label: `Ward ${w.ward_number} · ${w.ward_name}`,
                value: w.id,
              }))}
              placeholder="Select ward"
              required
              {...register('wardId', {
                onChange: () => {
                  setWardMatchMethod('manual')
                  setWardDetectionNote(
                    'Ward selected manually (marked for administrator verification if outside GPS boundaries).',
                  )
                },
              })}
              disabled={wards.length === 0}
            />
            <TextField
              autoComplete="tel"
              label="Contact phone"
              readOnly
              value={profile.phone ?? 'Not provided'}
            />
            <TextField label="Contact email" readOnly value={profile.email} />
          </div>

          {wardDetectionNote && (
            <p className="text-mist flex items-center gap-2 text-xs">
              <MapPin aria-hidden="true" className="text-neon shrink-0" size={14} />
              {wardDetectionNote}
            </p>
          )}

          {duplicateChecked && duplicates.length > 0 && (
            <div className="border-warning/40 bg-warning/10 grid gap-2 rounded-xl border p-4 text-xs">
              <div className="text-warning flex items-center gap-2 font-semibold">
                <AlertTriangle aria-hidden="true" size={16} />
                Potential duplicate reports found within 150 meters (last 72 hours)
              </div>
              <ul className="grid gap-2">
                {duplicates.map((dup) => (
                  <li
                    className="border-line bg-panel flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                    key={dup.id}
                  >
                    <div>
                      <span className="text-neon font-semibold">
                        {dup.complaint_number}
                      </span>{' '}
                      · <span className="text-ink">{dup.title}</span>
                      <span className="text-muted block">
                        {dup.distance_meters} m away · {dup.status.replaceAll('_', ' ')}
                      </span>
                      {dup.similarity_score !== undefined && (
                        <span className="text-muted block">
                          Text similarity: {Math.round(dup.similarity_score * 100)}% ·{' '}
                          {dup.image_similarity_available
                            ? 'image similarity available'
                            : 'image similarity not configured'}
                        </span>
                      )}
                    </div>
                    <Button
                      onClick={() =>
                        setDuplicateOfId((cur) => (cur === dup.id ? null : dup.id))
                      }
                      size="sm"
                      variant={duplicateOfId === dup.id ? 'primary' : 'secondary'}
                    >
                      {duplicateOfId === dup.id ? 'Linked as duplicate' : 'Link related'}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!profile.phone && (
            <div className="border-warning/30 bg-warning/10 rounded-xl border px-4 py-3 text-sm">
              <p className="text-warning">
                Add a phone number before submitting a complaint.
              </p>
              <Button className="mt-2" onClick={onEditProfile} size="sm" variant="ghost">
                Edit profile
              </Button>
            </div>
          )}
        </Card>

        <Card className="grid gap-4">
          <div className="flex items-start gap-3">
            <span className="border-line bg-abyss text-neon flex size-10 shrink-0 items-center justify-center rounded-xl border">
              <Paperclip aria-hidden="true" size={17} />
            </span>
            <div>
              <h3 className="text-ink text-sm font-semibold">Add photographs</h3>
              <p className="text-muted mt-1 text-xs leading-5">
                Optional. Up to {MAX_EVIDENCE_IMAGES} JPEG, PNG, WebP, HEIC, or HEIF
                images; 10 MiB each. Camera photos can also feed AI classification.
              </p>
            </div>
          </div>
          <input
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            aria-describedby={errors.images ? 'complaint-images-error' : undefined}
            aria-invalid={Boolean(errors.images)}
            className="text-mist file:border-line file:bg-panel-raised file:text-ink file:hover:border-neon/30 w-full text-sm file:mr-3 file:min-h-10 file:rounded-xl file:border file:px-3 file:font-medium file:transition"
            id="complaint-images"
            multiple
            onChange={(event) => {
              const incoming = Array.from(event.currentTarget.files ?? [])
              const merged = mergeSelectedComplaintImages(
                selectedImages,
                incoming,
                MAX_EVIDENCE_IMAGES,
              )
              setImageNotice(merged.rejectedReason)
              setSelectedImages(merged.files)
              setValue('images', merged.files, {
                shouldValidate: true,
                shouldDirty: true,
              })
              event.currentTarget.value = ''
            }}
            type="file"
          />
          <p className="text-muted text-xs">
            {selectedImages.length} / {MAX_EVIDENCE_IMAGES} photographs attached (stored
            in private encrypted bucket <code>complaint-images</code>).
          </p>
          {imageNotice && (
            <p className="text-warning text-xs" role="status">
              {imageNotice}
            </p>
          )}
          {errors.images?.message && (
            <p className="text-danger text-xs" id="complaint-images-error">
              {errors.images.message}
            </p>
          )}
          {selectedImages.length > 0 && (
            <LocalImagePreviews files={selectedImages} label="Selected complaint image" />
          )}
          {selectedImages.length > 0 && (
            <ul className="grid gap-2">
              {selectedImages.map((image, index) => (
                <li
                  className="border-line bg-abyss flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
                  key={`${image.name}-${image.lastModified}`}
                >
                  <span className="text-mist truncate">{image.name}</span>
                  <Button
                    onClick={() => {
                      const nextImages = selectedImages.filter(
                        (_, imageIndex) => imageIndex !== index,
                      )
                      setSelectedImages(nextImages)
                      setValue('images', nextImages, {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
                    }}
                    size="sm"
                    variant="ghost"
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {!categoryLoading && categories.length === 0 && (
          <EmptyState
            description="An administrator must add an active category before reports can be submitted."
            title="Reporting is temporarily unavailable"
          />
        )}
        <Button
          className="w-full sm:w-fit"
          disabled={
            categoryLoading ||
            categories.length === 0 ||
            wards.length === 0 ||
            !profile.phone
          }
          loading={isSubmitting}
          type="submit"
        >
          Submit complaint
        </Button>
      </form>

      <Suspense fallback={null}>
        {qrModalOpen && (
          <QrScannerModal
            onClose={() => setQrModalOpen(false)}
            onDetected={(code) => void handleBinLookup(code)}
            open={qrModalOpen}
          />
        )}
      </Suspense>
    </>
  )
}

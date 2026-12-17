import { z } from 'zod'

export const STANDARD_WASTE_CATEGORIES = [
  'Household waste',
  'Plastic waste',
  'Construction waste',
  'Industrial waste',
  'Medical waste',
  'Electronic waste',
  'Organic waste',
  'Illegal dumping',
  'Overflowing garbage bins',
  'Drainage waste',
  'Other waste',
] as const

export const complaintPriorityValues = ['low', 'normal', 'high', 'urgent'] as const
export type ComplaintPriorityValue = (typeof complaintPriorityValues)[number]

export const COMPLAINT_PRIORITY_OPTIONS: Array<{
  value: ComplaintPriorityValue
  label: string
}> = [
  { value: 'low', label: 'Low — Routine cleanup' },
  { value: 'normal', label: 'Normal — Standard municipal SLA' },
  { value: 'high', label: 'High — Rapid response needed' },
  { value: 'urgent', label: 'Urgent — Public health / hazard' },
]

export const MAX_COMPLAINT_IMAGE_COUNT = 5
export const MAX_COMPLAINT_IMAGE_BYTES = 10 * 1024 * 1024

export const ALLOWED_COMPLAINT_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

export const complaintFormFieldsSchema = z
  .object({
    title: z.string().trim().min(3, 'Enter at least 3 characters.').max(160),
    categoryId: z.string().uuid('Choose a waste category.'),
    wardId: z.string().uuid('Select the complaint ward.'),
    priority: z.enum(complaintPriorityValues),
    incidentAt: z.string().min(1, 'Select the incident date and time.'),
    description: z
      .string()
      .trim()
      .min(10, 'Add at least 10 characters of detail.')
      .max(5000),
    address: z.string().trim().min(3, 'Enter the incident location.').max(500),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
  })
  .refine((values) => (values.latitude === null) === (values.longitude === null), {
    message: 'Capture both location coordinates together.',
    path: ['latitude'],
  })

export interface FileLike {
  name: string
  size: number
  type: string
  lastModified: number
}

export function mergeSelectedComplaintImages<T extends FileLike>(
  existing: readonly T[],
  incoming: readonly T[],
  maxCount = MAX_COMPLAINT_IMAGE_COUNT,
): { files: T[]; rejectedReason: string | null } {
  const validIncoming: T[] = []
  let rejectedReason: string | null = null

  for (const file of incoming) {
    if (!ALLOWED_COMPLAINT_IMAGE_TYPES.has(file.type)) {
      rejectedReason = 'Only JPEG, PNG, WebP, HEIC, or HEIF images are allowed.'
      continue
    }
    if (file.size === 0 || file.size > MAX_COMPLAINT_IMAGE_BYTES) {
      rejectedReason = 'Each image must be larger than 0 bytes and 10 MiB or smaller.'
      continue
    }
    validIncoming.push(file)
  }

  const seen = new Set(existing.map((f) => `${f.name}:${f.size}:${f.lastModified}`))
  const combined = [...existing]

  for (const file of validIncoming) {
    const key = `${file.name}:${file.size}:${file.lastModified}`
    if (seen.has(key)) continue
    if (combined.length >= maxCount) {
      rejectedReason = `Maximum ${maxCount} photographs per complaint reached.`
      break
    }
    seen.add(key)
    combined.push(file)
  }

  return { files: combined, rejectedReason }
}

export interface TrackingStep {
  key:
    | 'submitted'
    | 'under_review'
    | 'verified'
    | 'assigned'
    | 'in_progress'
    | 'resolved'
    | 'reopened'
    | 'rejected'
  label: string
  state: 'completed' | 'current' | 'upcoming' | 'rejected'
  timestamp: string | null
}

const orderedPipeline: Array<{
  key: 'submitted' | 'under_review' | 'verified' | 'assigned' | 'in_progress' | 'resolved'
  label: string
}> = [
  { key: 'submitted', label: 'Submitted' },
  { key: 'under_review', label: 'Under Review' },
  { key: 'verified', label: 'Verified' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'resolved', label: 'Resolved' },
]

export function buildComplaintTrackingSteps(
  currentStatus: string,
  timeline: ReadonlyArray<{ new_status: string; changed_at: string }>,
): TrackingStep[] {
  const timeByStatus = new Map<string, string>()
  for (const entry of timeline) {
    timeByStatus.set(entry.new_status, entry.changed_at)
  }

  if (currentStatus === 'rejected' || currentStatus === 'cancelled') {
    const steps: TrackingStep[] = orderedPipeline
      .filter((step) => timeByStatus.has(step.key) || step.key === 'submitted')
      .map((step) => ({
        key: step.key,
        label: step.label,
        state: 'completed',
        timestamp: timeByStatus.get(step.key) ?? null,
      }))
    steps.push({
      key: 'rejected',
      label: currentStatus === 'cancelled' ? 'Cancelled' : 'Rejected',
      state: 'rejected',
      timestamp: timeByStatus.get(currentStatus) ?? null,
    })
    return steps
  }

  if (currentStatus === 'reopened') {
    const steps: TrackingStep[] = orderedPipeline
      .filter((step) => timeByStatus.has(step.key) || step.key === 'submitted')
      .map((step) => ({
        key: step.key,
        label: step.label,
        state: 'completed',
        timestamp: timeByStatus.get(step.key) ?? null,
      }))
    steps.push({
      key: 'reopened',
      label: 'Reopened',
      state: 'current',
      timestamp: timeByStatus.get('reopened') ?? null,
    })
    return steps
  }

  const currentIdx = Math.max(
    0,
    orderedPipeline.findIndex((step) => step.key === currentStatus),
  )

  return orderedPipeline.map((step, index) => ({
    key: step.key,
    label: step.label,
    state:
      index < currentIdx
        ? 'completed'
        : index === currentIdx
          ? currentStatus === 'resolved'
            ? 'completed'
            : 'current'
          : 'upcoming',
    timestamp: timeByStatus.get(step.key) ?? null,
  }))
}

export function canCitizenEditOrDeleteComplaint(): false {
  // Citizens cannot mutate or delete submitted complaints or other citizens' records;
  // workflow transitions belong exclusively to authorized municipal staff.
  return false
}

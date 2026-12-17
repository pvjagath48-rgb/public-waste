import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import {
  listCitizenComplaints,
  listCitizenFeedback,
  submitCitizenFeedback,
  type ComplaintRecord,
  type FeedbackRecord,
} from '../../../services/citizenService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { formatDashboardDate } from './citizenUi.ts'

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comments: z.string().trim().max(2000, 'Comments must be 2000 characters or fewer.'),
})

type FeedbackValues = z.infer<typeof feedbackSchema>

interface FeedbackLoadState {
  complaints: ComplaintRecord[]
  total: number
  feedback: FeedbackRecord[]
  error: string | null
}

interface CitizenFeedbackProps {
  userId: string
  onOpenComplaint: (complaintId: string) => void
}

export function CitizenFeedback({ userId, onOpenComplaint }: CitizenFeedbackProps) {
  const [loadState, setLoadState] = useState<FeedbackLoadState | null>(null)
  const [revision, setRevision] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    let active = true
    void Promise.all([
      listCitizenComplaints(userId, {
        search: '',
        status: 'resolved',
        offset: 0,
        limit: 25,
      }),
      listCitizenFeedback(userId),
    ])
      .then(([complaints, feedback]) => {
        if (active) {
          setLoadState({
            complaints: complaints.complaints,
            total: complaints.total,
            feedback,
            error: null,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadState({
            complaints: [],
            total: 0,
            feedback: [],
            error: getFriendlyAuthError(error),
          })
        }
      })
    return () => {
      active = false
    }
  }, [revision, userId])

  async function loadMore() {
    if (!loadState || loadingMore || loadState.complaints.length >= loadState.total)
      return
    setLoadingMore(true)
    try {
      const result = await listCitizenComplaints(userId, {
        search: '',
        status: 'resolved',
        offset: loadState.complaints.length,
        limit: 25,
      })
      setLoadState({
        ...loadState,
        complaints: [...loadState.complaints, ...result.complaints],
        total: result.total,
      })
    } catch (error) {
      setLoadState({ ...loadState, error: getFriendlyAuthError(error) })
    } finally {
      setLoadingMore(false)
    }
  }

  function recordFeedback(feedback: FeedbackRecord) {
    setLoadState((current) =>
      current
        ? {
            ...current,
            feedback: [
              feedback,
              ...current.feedback.filter(
                (item) => item.complaint_id !== feedback.complaint_id,
              ),
            ],
          }
        : current,
    )
  }

  if (!loadState) {
    return (
      <Card aria-busy="true">
        <p className="text-mist py-12 text-center text-sm" role="status">
          Loading resolved complaints…
        </p>
      </Card>
    )
  }
  if (loadState.error) {
    return (
      <ErrorState
        description={loadState.error}
        onRetry={() => setRevision((value) => value + 1)}
      />
    )
  }
  if (loadState.total === 0) {
    return (
      <EmptyState
        description="Once one of your complaints is resolved, you can share a rating and comments here."
        title="No resolved complaints to rate"
      />
    )
  }

  const feedbackByComplaint = new Map(
    loadState.feedback.map((feedback) => [feedback.complaint_id, feedback]),
  )

  return (
    <div className="grid gap-4">
      {loadState.complaints.map((complaint) => {
        const existingFeedback = feedbackByComplaint.get(complaint.id)
        return (
          <Card className="grid gap-4" key={complaint.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <button
                className="text-left"
                onClick={() => onOpenComplaint(complaint.id)}
                type="button"
              >
                <span className="text-neon text-xs font-semibold">
                  {complaint.complaint_number}
                </span>
                <span className="hover:text-neon text-ink mt-1 block text-sm font-semibold">
                  {complaint.title}
                </span>
              </button>
              <span className="text-muted text-xs">
                {formatDashboardDate(complaint.updated_at)}
              </span>
            </div>
            {existingFeedback ? (
              <div className="border-line bg-abyss rounded-xl border p-4">
                <p className="text-neon text-sm font-semibold">
                  Your rating: {existingFeedback.rating} / 5
                </p>
                {existingFeedback.comments && (
                  <p className="text-mist mt-2 text-sm leading-6">
                    {existingFeedback.comments}
                  </p>
                )}
              </div>
            ) : (
              <FeedbackForm
                complaint={complaint}
                userId={userId}
                onSubmitted={recordFeedback}
              />
            )}
          </Card>
        )
      })}
      {loadState.complaints.length < loadState.total && (
        <Button
          className="mx-auto"
          loading={loadingMore}
          onClick={() => void loadMore()}
          variant="secondary"
        >
          Load more resolved complaints
        </Button>
      )}
    </div>
  )
}

function FeedbackForm({
  complaint,
  userId,
  onSubmitted,
}: {
  complaint: ComplaintRecord
  userId: string
  onSubmitted: (feedback: FeedbackRecord) => void
}) {
  const [requestError, setRequestError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FeedbackValues>({
    resolver: zodResolver(feedbackSchema),
    defaultValues: { rating: 5, comments: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setRequestError(null)
    try {
      const feedback = await submitCitizenFeedback({
        userId,
        complaintId: complaint.id,
        rating: values.rating,
        comments: values.comments.trim(),
      })
      onSubmitted(feedback)
    } catch (error) {
      setRequestError(getFriendlyAuthError(error))
    }
  })

  return (
    <form
      className="grid gap-4 sm:grid-cols-[12rem_1fr_auto]"
      noValidate
      onSubmit={onSubmit}
    >
      {requestError && (
        <p className="text-danger text-sm sm:col-span-3" role="alert">
          {requestError}
        </p>
      )}
      <SelectField
        error={errors.rating?.message}
        label="Rating"
        options={[
          { label: '5 · Excellent', value: '5' },
          { label: '4 · Good', value: '4' },
          { label: '3 · Okay', value: '3' },
          { label: '2 · Poor', value: '2' },
          { label: '1 · Very poor', value: '1' },
        ]}
        {...register('rating', { valueAsNumber: true })}
      />
      <TextField
        error={errors.comments?.message}
        label="Comments (optional)"
        maxLength={2000}
        placeholder="Share a brief note about the resolution"
        {...register('comments')}
      />
      <Button className="self-end" loading={isSubmitting} type="submit">
        Submit feedback
      </Button>
    </form>
  )
}

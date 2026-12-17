import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthPageShell } from '../../components/auth/AuthPageShell.tsx'
import { Button } from '../../components/ui/Button.tsx'
import { TextField } from '../../components/ui/TextField.tsx'
import { useAuth } from '../../context/useAuth.ts'
import { getFriendlyAuthError } from '../../services/authErrors.ts'
import {
  getDashboardPath,
  getOwnProfile,
  updatePassword,
} from '../../services/authService.ts'

const resetPasswordSchema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters.').max(72),
    confirmPassword: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })

type ResetPasswordValues = z.infer<typeof resetPasswordSchema>

export function ResetPasswordPage() {
  const [requestError, setRequestError] = useState<string | null>(null)
  const [linkExpired, setLinkExpired] = useState(false)
  const navigate = useNavigate()
  const { session, sessionLoading } = useAuth()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  const onSubmit = handleSubmit(async ({ password }) => {
    setRequestError(null)
    setLinkExpired(false)
    if (!session) {
      setLinkExpired(true)
      return
    }

    try {
      await updatePassword(password)
      const profile = await getOwnProfile(session.user.id)
      navigate(getDashboardPath(profile.role), { replace: true })
    } catch (error) {
      const friendlyError = getFriendlyAuthError(error)
      setRequestError(friendlyError)
      setLinkExpired(
        friendlyError.includes('expired') ||
          friendlyError.includes('new password reset link'),
      )
    }
  })

  return (
    <AuthPageShell
      description="Choose a new password for your account."
      eyebrow="SECURE YOUR ACCOUNT"
      title="Set a new password"
    >
      {sessionLoading ? (
        <AuthMessage tone="info">Checking your secure reset link…</AuthMessage>
      ) : !session ? (
        <div className="grid gap-5">
          <AuthMessage>
            This reset link is missing, expired, or has already been used. Request a fresh
            link to continue.
          </AuthMessage>
          <ButtonLinkForgot />
        </div>
      ) : (
        <form className="grid gap-5" noValidate onSubmit={onSubmit}>
          {requestError && <AuthMessage>{requestError}</AuthMessage>}
          {linkExpired && (
            <p className="text-sm">
              <Link
                className="text-neon hover:text-ink font-medium"
                to="/forgot-password"
              >
                Request another reset link
              </Link>
            </p>
          )}
          <TextField
            autoComplete="new-password"
            error={errors.password?.message}
            label="New password"
            maxLength={72}
            placeholder="At least 8 characters"
            required
            type="password"
            {...register('password')}
          />
          <TextField
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
            label="Confirm new password"
            maxLength={72}
            placeholder="Enter your new password again"
            required
            type="password"
            {...register('confirmPassword')}
          />
          <Button className="w-full" loading={isSubmitting} type="submit">
            Update password
          </Button>
        </form>
      )}
    </AuthPageShell>
  )
}

function ButtonLinkForgot() {
  return (
    <Link
      className="border-line-bright text-mist hover:border-neon/35 hover:text-ink inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold transition"
      to="/forgot-password"
    >
      Request a new reset link
    </Link>
  )
}

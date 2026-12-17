import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthPageShell } from '../../components/auth/AuthPageShell.tsx'
import { Button } from '../../components/ui/Button.tsx'
import { TextField } from '../../components/ui/TextField.tsx'
import { getFriendlyAuthError } from '../../services/authErrors.ts'
import { sendPasswordResetEmail } from '../../services/authService.ts'

const emailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(320),
})

type EmailValues = z.infer<typeof emailSchema>

export function ForgotPasswordPage() {
  const [requestError, setRequestError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EmailValues>({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = handleSubmit(async ({ email }) => {
    setRequestError(null)
    setSent(false)
    try {
      await sendPasswordResetEmail(email.trim().toLowerCase())
      setSent(true)
    } catch (error) {
      setRequestError(getFriendlyAuthError(error))
    }
  })

  return (
    <AuthPageShell
      description="We’ll send a secure link to the email address associated with your account."
      eyebrow="ACCOUNT RECOVERY"
      title="Reset your password"
    >
      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {requestError && <AuthMessage>{requestError}</AuthMessage>}
        {sent && (
          <AuthMessage tone="success">
            If an account exists for that email, a password reset link is on its way.
            Check your inbox.
          </AuthMessage>
        )}
        <TextField
          autoComplete="email"
          error={errors.email?.message}
          label="Email"
          placeholder="you@example.com"
          required
          type="email"
          {...register('email')}
        />
        <Button className="w-full" loading={isSubmitting} type="submit">
          Send reset link
        </Button>
        <p className="text-center text-sm">
          <Link className="text-neon hover:text-ink font-medium" to="/login">
            Return to sign in
          </Link>
        </p>
      </form>
    </AuthPageShell>
  )
}

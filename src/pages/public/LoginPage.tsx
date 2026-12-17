import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardList,
  Eye,
  EyeOff,
  ShieldCheck,
  Truck,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthPageShell } from '../../components/auth/AuthPageShell.tsx'
import { Button } from '../../components/ui/Button.tsx'
import { ButtonLink } from '../../components/ui/ButtonLink.tsx'
import { Card } from '../../components/ui/Card.tsx'
import { StatusBadge } from '../../components/ui/StatusBadge.tsx'
import { TextField } from '../../components/ui/TextField.tsx'
import { useAuth } from '../../context/useAuth.ts'
import { getFriendlyAuthError } from '../../services/authErrors.ts'
import {
  getOwnProfile,
  resendSignupConfirmation,
  signInWithPassword,
  signOut,
} from '../../services/authService.ts'
import { isAdminRole } from '../../types/waste.ts'
import {
  getPostLoginPath,
  matchesPortal,
  PORTAL_CARDS,
  type LoginPortal,
} from '../../utils/rbac.ts'

export type { LoginPortal }

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(320),
  password: z.string().min(1, 'Enter your password.'),
})

type LoginValues = z.infer<typeof loginSchema>

interface LoginRouteState {
  from?: { pathname?: string; search?: string }
}

const portalIcons: Record<LoginPortal, typeof ShieldCheck> = {
  admin: ShieldCheck,
  citizen: ClipboardList,
  worker: Truck,
}

export function LoginPage({ fixedPortal }: { fixedPortal?: LoginPortal }) {
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null)
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { session, profile, sessionLoading, profileLoading } = useAuth()
  const routeState = location.state as LoginRouteState | null
  const returnFrom = routeState?.from

  const queryPortal = searchParams.get('portal')
  const activePortal: LoginPortal | null =
    fixedPortal ??
    (queryPortal === 'admin' || queryPortal === 'citizen' || queryPortal === 'worker'
      ? queryPortal
      : null)

  const currentMeta = activePortal ? PORTAL_CARDS[activePortal] : null

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  useEffect(() => {
    if (session && profile && !profileLoading && profile.account_status === 'active') {
      if (!activePortal || matchesPortal(activePortal, profile.role)) {
        navigate(getPostLoginPath(returnFrom, profile.role), { replace: true })
      }
    }
  }, [activePortal, navigate, profile, profileLoading, returnFrom, session])

  const onSubmit = handleSubmit(async (values) => {
    setRequestError(null)
    setUnconfirmedEmail(null)
    setResendState('idle')
    try {
      const user = await signInWithPassword(
        values.email.trim().toLowerCase(),
        values.password,
      )
      const userProfile = await getOwnProfile(user.id)
      if (userProfile.account_status !== 'active') {
        await signOut()
        setRequestError(
          'Your account is not active. Contact a system administrator for help.',
        )
        return
      }

      if (activePortal && !matchesPortal(activePortal, userProfile.role)) {
        await signOut()
        const rolePortal = isAdminRole(userProfile.role)
          ? 'Admin'
          : userProfile.role === 'worker'
            ? 'Worker'
            : 'Citizen'
        setRequestError(
          `This account has the ${userProfile.role.replace('_', ' ')} role and must sign in through the ${rolePortal} portal.`,
        )
        return
      }

      navigate(getPostLoginPath(returnFrom, userProfile.role), { replace: true })
    } catch (error) {
      const authError =
        typeof error === 'object' && error !== null
          ? (error as { code?: unknown; message?: unknown })
          : undefined
      const errorCode = typeof authError?.code === 'string' ? authError.code : ''
      const errorMessage =
        typeof authError?.message === 'string' ? authError.message.toLowerCase() : ''
      if (errorCode === 'email_not_confirmed' || errorMessage.includes('email not confirmed')) {
        setUnconfirmedEmail(values.email.trim().toLowerCase())
      }
      setRequestError(getFriendlyAuthError(error))
    }
  })

  async function handleResendConfirmation() {
    if (!unconfirmedEmail) return
    setResendState('sending')
    setRequestError(null)
    try {
      await resendSignupConfirmation(unconfirmedEmail)
      setResendState('sent')
    } catch (error) {
      setResendState('idle')
      setRequestError(getFriendlyAuthError(error))
    }
  }

  if (!activePortal) {
    return (
      <AuthPageShell
        description="Select your municipal portal below. After authentication, CleanCity automatically redirects you based on your database-verified role and ward permissions."
        eyebrow="THREE ROLE-VERIFIED LOGIN PORTALS"
        title="Sign in to CleanCity"
        wide
      >
        <div className="grid gap-5">
          {returnFrom?.pathname && (
            <AuthMessage tone="info">
              {`Sign in through the authorized portal to continue to ${returnFrom.pathname}.`}
            </AuthMessage>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            {(['admin', 'citizen', 'worker'] as const).map((portalKey) => {
              const card = PORTAL_CARDS[portalKey]
              const Icon = portalIcons[portalKey]
              return (
                <Card
                  className="bg-abyss/70 hover:border-neon/50 flex flex-col justify-between p-5 transition hover:-translate-y-0.5"
                  key={portalKey}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="border-neon/25 bg-neon/10 text-neon flex size-11 items-center justify-center rounded-xl border">
                        <Icon aria-hidden="true" size={20} />
                      </span>
                      <StatusBadge tone="success">{card.badge}</StatusBadge>
                    </div>
                    <h2 className="font-display text-ink mt-4 text-xl font-semibold">
                      {card.title}
                    </h2>
                    <p className="text-mist mt-2 text-xs leading-6">{card.description}</p>
                    <ul className="mt-4 grid gap-2">
                      {card.highlights.map((item) => (
                        <li
                          className="text-muted flex items-start gap-2 text-xs leading-5"
                          key={item}
                        >
                          <Check
                            aria-hidden="true"
                            className="text-neon mt-0.5 shrink-0"
                            size={13}
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 grid gap-2">
                    <ButtonLink
                      className="w-full"
                      to={card.path}
                      trailingIcon={<ArrowRight aria-hidden="true" size={15} />}
                    >
                      {card.label}
                    </ButtonLink>
                    {portalKey === 'citizen' && (
                      <ButtonLink className="w-full" to="/register" variant="secondary">
                        Create citizen account
                      </ButtonLink>
                    )}
                  </div>
                </Card>
              )
            })}
          </div>

          <p className="text-muted text-center text-xs leading-5">
            Protected by Supabase Authentication, PostgreSQL Row Level Security (RLS), and
            server-side role verification.{' '}
            <Link className="text-neon hover:underline" to="/forgot-password">
              Reset password
            </Link>
          </p>
        </div>
      </AuthPageShell>
    )
  }

  return (
    <AuthPageShell
      description={currentMeta!.description}
      eyebrow={currentMeta!.eyebrow}
      title={currentMeta!.label}
    >
      <div className="mb-6 grid grid-cols-3 gap-2">
        {(['admin', 'citizen', 'worker'] as const).map((portalKey) => {
          const item = PORTAL_CARDS[portalKey]
          const Icon = portalIcons[portalKey]
          const selected = activePortal === portalKey
          return (
            <Link
              className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center text-xs font-semibold transition ${
                selected
                  ? 'border-neon bg-neon/10 text-neon shadow-sm'
                  : 'border-line bg-abyss text-mist hover:border-line-bright hover:text-ink'
              }`}
              key={portalKey}
              to={item.path}
            >
              <Icon aria-hidden="true" size={16} />
              <span>{item.label}</span>
            </Link>
          )
        })}
      </div>

      <form className="grid gap-5" noValidate onSubmit={onSubmit}>
        {currentMeta && <AuthMessage tone="info">{currentMeta.notice}</AuthMessage>}
        {returnFrom?.pathname && (
          <AuthMessage tone="info">
            {`Sign in to continue to the requested page (${returnFrom.pathname}).`}
          </AuthMessage>
        )}
        {requestError && <AuthMessage>{requestError}</AuthMessage>}
        {unconfirmedEmail && (
          <div className="grid gap-2">
            {resendState === 'sent' ? (
              <AuthMessage tone="success">
                A new verification link was sent. Check your inbox and spam folder.
              </AuthMessage>
            ) : (
              <Button
                className="w-full"
                loading={resendState === 'sending'}
                onClick={handleResendConfirmation}
                type="button"
                variant="secondary"
              >
                Resend verification email
              </Button>
            )}
          </div>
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
        <div className="grid gap-2">
          <div className="relative">
            <TextField
              autoComplete="current-password"
              className="pr-12"
              error={errors.password?.message}
              label="Password"
              placeholder="Enter your password"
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
          <div className="flex items-center justify-between gap-2 text-xs">
            <Link
              className="text-neon hover:text-ink w-fit font-medium"
              to="/forgot-password"
            >
              Forgot password?
            </Link>
            <Link
              className="text-muted hover:text-ink inline-flex items-center gap-1"
              to="/login"
            >
              <ArrowLeft aria-hidden="true" size={12} />
              All portal cards
            </Link>
          </div>
        </div>
        <Button className="w-full" loading={isSubmitting} type="submit">
          Sign in via {currentMeta!.label}
        </Button>
        <p className="text-muted text-center text-xs leading-5">
          Authentication and ward permissions are verified server-side by Supabase RLS.
        </p>
        {activePortal === 'citizen' && (
          <p className="text-mist text-center text-sm">
            New resident?{' '}
            <Link className="text-neon hover:text-ink font-medium" to="/register">
              Create a citizen account
            </Link>
          </p>
        )}
      </form>
      {sessionLoading || profileLoading ? (
        <span className="sr-only">Checking your current session</span>
      ) : null}
    </AuthPageShell>
  )
}

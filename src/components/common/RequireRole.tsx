import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import type { UserRole } from '../../types/waste.ts'
import { useAuth } from '../../context/useAuth.ts'
import { evaluateRouteAccess } from '../../utils/rbac.ts'
import { Button } from '../ui/Button.tsx'
import { ButtonLink } from '../ui/ButtonLink.tsx'
import { LoadingState } from '../ui/Spinner.tsx'

interface RequireRoleProps {
  roles: UserRole[]
  children: ReactNode
}

export function RequireRole({ roles, children }: RequireRoleProps) {
  const location = useLocation()
  const {
    session,
    profile,
    sessionLoading,
    profileLoading,
    sessionError,
    profileError,
    refreshProfile,
  } = useAuth()

  if (sessionLoading) return <LoadingState label="Restoring your secure session" />

  if (sessionError) {
    return (
      <section className="mx-auto grid min-h-[50vh] max-w-xl content-center px-4 text-center">
        <h1 className="font-display text-ink text-2xl font-semibold">
          Authentication is unavailable
        </h1>
        <p className="text-mist mt-3 text-sm leading-6">{sessionError}</p>
        <ButtonLink className="mx-auto mt-6" to="/login">
          Go to sign in
        </ButtonLink>
      </section>
    )
  }

  if (session && profileLoading) {
    return <LoadingState label="Checking your account access" />
  }

  if (profileError) {
    return (
      <section className="mx-auto grid min-h-[50vh] max-w-xl content-center px-4 text-center">
        <h1 className="font-display text-ink text-2xl font-semibold">
          We could not verify your account
        </h1>
        <p className="text-mist mt-3 text-sm leading-6">{profileError}</p>
        <Button className="mx-auto mt-6" onClick={refreshProfile} variant="secondary">
          Try again
        </Button>
      </section>
    )
  }

  const decision = evaluateRouteAccess({
    allowedRoles: roles,
    sessionPresent: Boolean(session),
    profile,
    pathname: location.pathname,
  })

  if (!decision.allowed) {
    if (decision.reason === 'unauthenticated' && decision.redirectTo) {
      return <Navigate replace state={{ from: location }} to={decision.redirectTo} />
    }
    if (decision.reason === 'inactive') {
      return (
        <section className="mx-auto grid min-h-[50vh] max-w-xl content-center px-4 text-center">
          <h1 className="font-display text-ink text-2xl font-semibold">
            Account access is paused
          </h1>
          <p className="text-mist mt-3 text-sm leading-6">
            Your account is not active. Contact a system administrator for help.
          </p>
          <ButtonLink className="mx-auto mt-6" to="/">
            Return home
          </ButtonLink>
        </section>
      )
    }
    return <Navigate replace to={decision.redirectTo ?? '/login'} />
  }

  return children
}

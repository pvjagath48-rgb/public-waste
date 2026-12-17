import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AuthContext } from './authContext.ts'
import { getSupabaseConfig } from '../lib/supabase.ts'
import { getFriendlyAuthError } from '../services/authErrors.ts'
import { stopActiveWorkerLocationTracking } from '../services/gpsService.ts'
import {
  getCurrentSession,
  getOwnProfile,
  subscribeToAuthChanges,
  type UserProfile,
} from '../services/authService.ts'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [clientSetupError] = useState(() => {
    try {
      getSupabaseConfig()
      return null
    } catch (error) {
      return getFriendlyAuthError(error)
    }
  })
  const [sessionLoading, setSessionLoading] = useState(clientSetupError === null)
  const [sessionError, setSessionError] = useState<string | null>(clientSetupError)
  const [profileRevision, setProfileRevision] = useState(0)
  const [profileResult, setProfileResult] = useState<{
    userId: string
    revision: number
    profile?: UserProfile
    error?: string
  } | null>(null)

  const refreshProfile = useCallback(() => {
    setProfileRevision((revision) => revision + 1)
  }, [])

  useEffect(() => {
    if (clientSetupError) return

    let active = true
    let authEventReceived = false
    let unsubscribe: (() => void) | undefined

    void Promise.resolve()
      .then(() => {
        if (!active) return null
        unsubscribe = subscribeToAuthChanges((nextSession) => {
          if (!active) return
          authEventReceived = true
          if (!nextSession) {
            void stopActiveWorkerLocationTracking()
          }
          setSession(nextSession)
          setSessionError(null)
          setSessionLoading(false)
        })
        return getCurrentSession()
      })
      .then((currentSession) => {
        if (active && !authEventReceived) setSession(currentSession)
      })
      .catch((error: unknown) => {
        if (active && !authEventReceived) setSessionError(getFriendlyAuthError(error))
      })
      .finally(() => {
        if (active && !authEventReceived) setSessionLoading(false)
      })

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [clientSetupError])

  const userId = session?.user.id

  useEffect(() => {
    if (!userId) return

    let active = true

    void getOwnProfile(userId)
      .then((profile) => {
        if (active) setProfileResult({ userId, revision: profileRevision, profile })
      })
      .catch((error: unknown) => {
        if (active) {
          setProfileResult({
            userId,
            revision: profileRevision,
            error: getFriendlyAuthError(error),
          })
        }
      })

    return () => {
      active = false
    }
  }, [userId, profileRevision])

  useEffect(() => {
    if (!userId) return

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') refreshProfile()
    }

    window.addEventListener('focus', refreshProfile)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.removeEventListener('focus', refreshProfile)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [refreshProfile, userId])

  const profileMatchesSession =
    userId !== undefined &&
    profileResult !== null &&
    profileResult.userId === userId &&
    profileResult.revision === profileRevision
  const profile = profileMatchesSession ? (profileResult?.profile ?? null) : null
  const profileError = profileMatchesSession ? (profileResult?.error ?? null) : null
  const profileLoading = Boolean(userId) && !profileMatchesSession

  const value = useMemo(
    () => ({
      session,
      profile,
      sessionLoading,
      profileLoading,
      sessionError,
      profileError,
      refreshProfile,
    }),
    [
      session,
      profile,
      sessionLoading,
      profileLoading,
      sessionError,
      profileError,
      refreshProfile,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

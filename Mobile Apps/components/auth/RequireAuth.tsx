/**
 * Mobile equivalent of Website/src/Components/auth/RequireAuth.tsx.
 *
 * Wraps a role's route group. It waits for Clerk to restore the session,
 * loads the profile from GET /api/auth/me (the backend decides role and
 * activation), and sends the user elsewhere if the role does not match.
 * It changes what the user sees, not what they may do: every protected API
 * route still checks the token and role on the server.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Redirect, useRouter, type Href } from 'expo-router'
import { useAuth } from '@clerk/expo'
import {
  dashboardForRole,
  isAccountInactive,
  isProfileMissing,
  isUnauthorized,
  loadProfile,
  type UserProfile,
} from '@/lib/auth/api'
import { withTimeout } from '@/lib/auth/timeout'
import { AuthStatusScreen, FullScreenLoader, SessionLoader } from './AuthUI'

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.'

export function signInHref(authError?: string): Href {
  return authError
    ? { pathname: '/(auth)/sign-in', params: { authError } }
    : '/(auth)/sign-in'
}

const ProfileContext = createContext<UserProfile | null>(null)

/** The signed-in user's CertifyVault profile, inside a RequireAuth tree. */
export function useCurrentProfile(): UserProfile {
  const profile = useContext(ProfileContext)
  if (!profile) throw new Error('useCurrentProfile must be used inside <RequireAuth>.')
  return profile
}

/** Signs out of Clerk (clears the secure token cache) and returns to sign-in. */
export function useSignOutAndExit() {
  const { signOut } = useAuth()
  const router = useRouter()
  return useCallback(
    async (authError?: string) => {
      try {
        await withTimeout(signOut(), 10_000, 'Signing out took too long.')
      } catch (error) {
        console.warn('[CertifyVault auth] Sign-out did not complete:', error)
      } finally {
        router.replace(signInHref(authError))
      }
    },
    [router, signOut],
  )
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; profile: UserProfile }
  | { kind: 'missing' }
  | { kind: 'inactive' }
  | { kind: 'error'; message: string }

export function RequireAuth({ role, children }: { role: UserProfile['role']; children: ReactNode }) {
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const signOutAndExit = useSignOutAndExit()
  const router = useRouter()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return

    let active = true
    void (async () => {
      try {
        const profile = await loadProfile(getToken)
        if (!profile.isActive) {
          if (active) setState({ kind: 'inactive' })
          return
        }
        if (active) setState({ kind: 'ready', profile })
      } catch (error) {
        if (!active) return
        if (isUnauthorized(error)) {
          // Expired or revoked session: clear it locally as well.
          void signOutAndExit(SESSION_EXPIRED_MESSAGE)
          return
        }
        if (isProfileMissing(error)) setState({ kind: 'missing' })
        else if (isAccountInactive(error)) setState({ kind: 'inactive' })
        else
          setState({
            kind: 'error',
            message: error instanceof Error ? error.message : 'Unable to validate your account.',
          })
      }
    })()

    return () => {
      active = false
    }
  }, [attempt, getToken, isLoaded, isSignedIn, signOutAndExit])

  if (!isLoaded) return <SessionLoader />
  if (!isSignedIn) return <Redirect href={signInHref()} />

  if (state.kind === 'missing') {
    return (
      <AuthStatusScreen
        icon="person-add-outline"
        title="Finish setting up your account"
        message="Your login is valid, but no CertifyVault profile is linked to it yet. Complete registration to continue."
        actions={[
          { label: 'Complete registration', primary: true, onPress: () => router.replace('/(auth)/create_one_free') },
          { label: 'Sign out', onPress: () => void signOutAndExit() },
        ]}
      />
    )
  }
  if (state.kind === 'inactive') {
    return (
      <AuthStatusScreen
        icon="time-outline"
        title="Account activation required"
        message="Your account is inactive. Please contact an administrator for activation."
        actions={[{ label: 'Sign out', primary: true, onPress: () => void signOutAndExit() }]}
      />
    )
  }
  if (state.kind === 'error') {
    return (
      <AuthStatusScreen
        title="Unable to verify your account"
        message={state.message}
        actions={[
          {
            label: 'Try again',
            primary: true,
            onPress: () => {
              setState({ kind: 'loading' })
              setAttempt(n => n + 1)
            },
          },
          { label: 'Sign out', onPress: () => void signOutAndExit() },
        ]}
      />
    )
  }
  if (state.kind === 'loading') return <FullScreenLoader message="Verifying your account..." />

  if (state.profile.role !== role) {
    const target = dashboardForRole(state.profile.role)
    return <Redirect href={target ?? '/(auth)/auth-callback'} />
  }

  return <ProfileContext.Provider value={state.profile}>{children}</ProfileContext.Provider>
}

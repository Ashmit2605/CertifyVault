/**
 * Mobile equivalent of Website/src/Pages/AuthCallback.tsx.
 * After any successful Clerk sign-in, ask the backend who this user is and
 * route them to their role's dashboard.
 */
import { useEffect, useState } from 'react'
import { Linking } from 'react-native'
import { Redirect, useRouter } from 'expo-router'
import { useAuth } from '@clerk/expo'
import {
  dashboardForRole,
  ApiError,
  isAccountInactive,
  isProfileMissing,
  isUnauthorized,
  loadProfile,
} from '@/lib/auth/api'
import { AuthStatusScreen, FullScreenLoader, SessionLoader } from '@/components/auth/AuthUI'
import { signInHref, useSignOutAndExit } from '@/components/auth/RequireAuth'

type Outcome =
  | { kind: 'loading' }
  | { kind: 'admin' }
  | { kind: 'inactive' }
  | { kind: 'error'; message: string }

const websiteUrl = process.env.EXPO_PUBLIC_WEBSITE_URL

export default function AuthCallbackScreen() {
  const { getToken, isLoaded, isSignedIn } = useAuth()
  const router = useRouter()
  const signOutAndExit = useSignOutAndExit()
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return

    let active = true
    void (async () => {
      try {
        const profile = await loadProfile(getToken)
        if (!active) return
        if (!profile.isActive) {
          setOutcome({ kind: 'inactive' })
          return
        }
        const target = dashboardForRole(profile.role)
        if (target) router.replace(target)
        else setOutcome({ kind: 'admin' })
      } catch (error) {
        if (!active) return
        if (isProfileMissing(error)) {
          // Signed in with Clerk (e.g. via Google) but no CertifyVault profile yet.
          router.replace('/(auth)/create_one_free')
          return
        }
        if (isUnauthorized(error)) {
          // Clerk just accepted this session, so "expired" would be misleading:
          // usually the backend is configured for a different Clerk instance.
          console.warn('[CertifyVault auth] /auth/me rejected the session:', error instanceof ApiError ? error.message : error)
          setOutcome({
            kind: 'error',
            message: 'CertifyVault could not verify your session. Try again, or sign out and sign in once more.',
          })
          return
        }
        if (isAccountInactive(error)) {
          setOutcome({ kind: 'inactive' })
          return
        }
        setOutcome({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unable to validate your account.',
        })
      }
    })()

    return () => {
      active = false
    }
  }, [attempt, getToken, isLoaded, isSignedIn, router])

  if (!isLoaded) return <SessionLoader />
  if (!isSignedIn) return <Redirect href={signInHref()} />

  if (outcome.kind === 'inactive') {
    return (
      <AuthStatusScreen
        icon="time-outline"
        title="Account activation required"
        message="Your account is inactive. Please contact an administrator for activation."
        actions={[{ label: 'Sign out', primary: true, onPress: () => void signOutAndExit() }]}
      />
    )
  }
  if (outcome.kind === 'admin') {
    return (
      <AuthStatusScreen
        icon="desktop-outline"
        title="Admin console is on the web"
        message="CertifyVault administration is only available on the website. Sign in there to manage accounts and institutions."
        actions={[
          ...(websiteUrl
            ? [{ label: 'Open website', primary: true, onPress: () => void Linking.openURL(`${websiteUrl.replace(/\/+$/, '')}/app/login`) }]
            : []),
          { label: 'Sign out', primary: !websiteUrl, onPress: () => void signOutAndExit() },
        ]}
      />
    )
  }
  if (outcome.kind === 'error') {
    return (
      <AuthStatusScreen
        title="Unable to verify your account"
        message={outcome.message}
        actions={[
          {
            label: 'Try again',
            primary: true,
            onPress: () => {
              setOutcome({ kind: 'loading' })
              setAttempt(n => n + 1)
            },
          },
          { label: 'Sign out', onPress: () => void signOutAndExit() },
        ]}
      />
    )
  }

  return <FullScreenLoader message="Signing you in..." />
}

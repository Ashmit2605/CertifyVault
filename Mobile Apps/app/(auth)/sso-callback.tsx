/**
 * Finishes a Google sign-in whose return link was not picked up by the sign-in
 * screen, e.g. Android closed the app while the browser was open. In the usual
 * case the sign-in screen handles the link itself and this never opens
 * (see lib/auth/sso.ts).
 */
import { useEffect, useRef } from 'react'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { useAuth } from '@clerk/expo'
import { useSignIn, useSignUp } from '@clerk/expo/legacy'
import { FullScreenLoader, SessionLoader } from '@/components/auth/AuthUI'
import { signInHref } from '@/components/auth/RequireAuth'
import { authErrorMessage } from '@/lib/auth/errors'
import { withTimeout } from '@/lib/auth/timeout'

const INTERRUPTED = 'Google sign-in was interrupted. Please try again.'

export default function SsoCallbackScreen() {
  const router = useRouter()
  const { rotating_token_nonce: nonce } = useLocalSearchParams<{ rotating_token_nonce?: string }>()
  const { isLoaded, isSignedIn } = useAuth()
  const { signIn, setActive } = useSignIn()
  const { signUp } = useSignUp()
  // The nonce is single use, so the callback must run once.
  const handled = useRef(false)

  useEffect(() => {
    if (!isLoaded || isSignedIn || !signIn || !signUp || handled.current) return
    handled.current = true

    const finish = async () => {
      if (!nonce) throw new Error(INTERRUPTED)
      // Same steps as Clerk's useSSO() after the browser returns.
      await signIn.reload({ rotatingTokenNonce: nonce })
      if (signIn.firstFactorVerification.status === 'transferable') await signUp.create({ transfer: true })
      const session = signUp.createdSessionId ?? signIn.createdSessionId
      if (!session) throw new Error(INTERRUPTED)
      // isSignedIn then turns true and the <Redirect> below takes over.
      await setActive({ session })
    }
    withTimeout(finish(), 30_000, 'Google sign-in is taking too long. Check your connection and try again.').catch(
      error => router.replace(signInHref(authErrorMessage(error, INTERRUPTED))),
    )
  }, [isLoaded, isSignedIn, nonce, router, setActive, signIn, signUp])

  if (!isLoaded) return <SessionLoader />
  if (isSignedIn) return <Redirect href="/(auth)/auth-callback" />
  return <FullScreenLoader message="Finishing Google sign-in..." />
}

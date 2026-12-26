/**
 * Finishes a Google sign-in whose return link was not picked up by the sign-in
 * screen, e.g. Android closed the app while the browser was open. In the usual
 * case the sign-in screen handles the link itself and this never opens
 * (see lib/auth/sso.ts).
 */
import { useEffect, useRef } from 'react'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { useAuth, useClerk, useSignUp } from '@clerk/expo'
import { FullScreenLoader, SessionLoader } from '@/components/auth/AuthUI'
import { signInHref } from '@/components/auth/RequireAuth'
import { authErrorMessage } from '@/lib/auth/errors'
import { SSO_TIMEOUT_ERROR, ssoNonceError } from '@/lib/auth/sso'
import { withTimeout } from '@/lib/auth/timeout'

const INTERRUPTED = 'Google sign-in was interrupted. Please try again.'

export default function SsoCallbackScreen() {
  const router = useRouter()
  const { rotating_token_nonce: nonce } = useLocalSearchParams<{ rotating_token_nonce?: string }>()
  const { isLoaded, isSignedIn } = useAuth()
  const { client, setActive } = useClerk()
  const { signUp } = useSignUp()
  // The nonce is single use, so the callback must run once.
  const handled = useRef(false)

  useEffect(() => {
    if (
      !isLoaded ||
      isSignedIn ||
      !client ||
      !signUp ||
      handled.current
    ) return
    handled.current = true

    const finish = async () => {
      if (!nonce) throw new Error(ssoNonceError())
      const currentSignIn = (
        await client.signIn.reload({ rotatingTokenNonce: nonce })
      ).__internal_future
      const needsSignUp = currentSignIn.firstFactorVerification.status === 'transferable'
      if (needsSignUp) {
        const { error } = await signUp.create({ transfer: true })
        if (error) throw error
      }

      const authResource = needsSignUp ? signUp : currentSignIn
      if (authResource.createdSessionId) {
        const { error } = await authResource.finalize()
        if (error) throw error
      } else if (authResource.existingSession) {
        await setActive({ session: authResource.existingSession.sessionId })
      } else {
        throw new Error(INTERRUPTED)
      }
    }
    withTimeout(finish(), 30_000, SSO_TIMEOUT_ERROR).catch(
      error => router.replace(signInHref(authErrorMessage(error, INTERRUPTED))),
    )
  }, [client, isLoaded, isSignedIn, nonce, router, setActive, signUp])

  if (!isLoaded) return <SessionLoader />
  if (isSignedIn) return <Redirect href="/(auth)/auth-callback" />
  return <FullScreenLoader message="Finishing Google sign-in..." />
}

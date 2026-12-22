/**
 * "Log out of all devices" for the Settings screens — same as the website:
 * POST /settings/sessions/revoke-all (the backend ends every Clerk session of
 * this user, on the website and in the app), then sign this device out.
 */
import { useCallback } from 'react'
import { useSignOutAndExit } from './RequireAuth'
import { revokeAllSessions } from '@/lib/api/settings'
import { useApiToken } from '@/lib/api/useApiQuery'

/** Resolves with an error message if the sessions could not be ended (this device then stays signed in). */
export function useSignOutAllDevices() {
  const requireToken = useApiToken()
  const signOutAndExit = useSignOutAndExit()

  return useCallback(async (): Promise<string | null> => {
    try {
      await revokeAllSessions(await requireToken())
    } catch (error) {
      return error instanceof Error ? error.message : 'Sessions could not be revoked.'
    }
    // This session is already revoked server-side, so signOut may reject; it
    // still clears the local session and returns to sign-in either way.
    await signOutAndExit().catch(() => { })
    return null
  }, [requireToken, signOutAndExit])
}
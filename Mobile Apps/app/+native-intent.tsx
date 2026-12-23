import { isSsoCallbackUrl, isWaitingForSsoCallback } from '@/lib/auth/sso'

/**
 * Decides where incoming deep links go. Returning null leaves the current
 * screen alone: the sign-in screen is already handling its own OAuth return,
 * and navigating away from it would stop it from finishing.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (!initial && isWaitingForSsoCallback() && isSsoCallbackUrl(path)) return null
  return path
}

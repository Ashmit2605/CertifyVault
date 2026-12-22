import { isClerkAPIResponseError } from '@clerk/expo'

/** Turns a Clerk or API error into a message that is safe to show the user. */
export function authErrorMessage(error: unknown, fallback: string): string {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors[0]
    return first?.longMessage || first?.message || fallback
  }
  if (error && typeof error === 'object') {
    const value = error as { longMessage?: unknown; message?: unknown }
    if (typeof value.longMessage === 'string' && value.longMessage) return value.longMessage
    if (typeof value.message === 'string' && value.message) return value.message
  }
  return fallback
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

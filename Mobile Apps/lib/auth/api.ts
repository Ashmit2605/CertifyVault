/**
 * CertifyVault account API — mobile port of Website/src/utils/authApi.ts.
 *
 * Uses the exact same backend endpoints, request bodies and response shapes
 * as the website. Authorization stays on the server: these calls only send the
 * Clerk session token; the backend resolves the user and role from it.
 */
import type { Href } from 'expo-router'
import { apiBaseUrl } from './config'
import { withTimeout } from './timeout'

export type AccountRole = 'issuer' | 'holder' | 'verifier'

export interface UserProfile {
  id: number
  clerkId: string
  email: string
  firstName: string
  lastName: string
  role: AccountRole | 'admin'
  institutionName: string | null
  isActive: boolean
  createdAt: string
}

/** Error carrying the HTTP status so callers can react to 401 / 403 / 404. */
export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

// Messages the backend returns (Backend/server/src/routes/auth.routes.ts).
// Matched the same way the website matches them.
export const PROFILE_MISSING_MESSAGE = 'No active CertifyVault profile'
export const ACCOUNT_INACTIVE_MESSAGE = 'contact an administrator for activation'

export function isProfileMissing(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 404 &&
    error.message.includes(PROFILE_MISSING_MESSAGE)
  )
}

export function isAccountInactive(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.message.includes(ACCOUNT_INACTIVE_MESSAGE)
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

const NO_RESPONSE_MESSAGE =
  'The account service did not respond in time. Check your connection and try again.'
const REQUEST_TIMEOUT_MS = 20_000
/** Requests with a body include photo uploads, which need longer on mobile data. */
const UPLOAD_TIMEOUT_MS = 60_000

/**
 * Authenticated JSON request against the shared backend.
 * `path` is relative to the API base, e.g. `/auth/me`.
 */
export async function apiRequest(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<unknown> {
  const method = (options.method ?? 'GET').toUpperCase()
  const endpoint = path.split(/[?#]/, 1)[0] || '/'
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, options.body ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS)

  let response: Response
  let body: unknown
  try {
    // JSON requests in this client always pass a string body. Do not rely on
    // `instanceof FormData` here: React Native/Expo can provide a FormData
    // object from a different runtime realm, which would make the check false
    // and incorrectly add `Content-Type: application/json` to file uploads.
    const isJsonBody = typeof options.body === 'string'
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(isJsonBody ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'application/json',
        ...options.headers,
      },
    })
    body = await response.json().catch(() => null)
    if (timedOut) throw new Error('Timed out while reading the response.')
  } catch (error) {
    console.error('[CertifyVault API] Network request failed:', {
      method,
      endpoint,
      error: timedOut ? 'Request timed out' : 'Network request failed',
      detail: error instanceof Error ? error.message : String(error),
    })

    throw new ApiError(
      timedOut
        ? NO_RESPONSE_MESSAGE
        : 'Unable to reach CertifyVault. Check your internet connection and try again.',
      0,
    )
  } finally {
    clearTimeout(timer)
  }

  if (!response.ok) {
    console.warn('[CertifyVault API] HTTP request failed:', {
      method,
      endpoint,
      status: response.status,
      error: 'HTTP request failed',
      detail:
        typeof body === 'object' && body !== null && 'message' in body
          ? body.message
          : body,
    })
    const message =
      typeof body === 'object' &&
        body !== null &&
        'message' in body &&
        typeof body.message === 'string'
        ? body.message
        : 'Unable to connect to the account service.'
    throw new ApiError(message, response.status)
  }

  return body
}

function parseUserProfile(response: unknown): UserProfile {
  if (typeof response !== 'object' || response === null || !('data' in response)) {
    throw new Error('The account service returned an invalid response.')
  }

  const { data } = response
  if (typeof data !== 'object' || data === null || !('user' in data)) {
    throw new Error('The account service returned an invalid user profile.')
  }

  const user = data.user
  if (
    typeof user !== 'object' ||
    user === null ||
    !('id' in user) ||
    typeof user.id !== 'number' ||
    !('clerkId' in user) ||
    typeof user.clerkId !== 'string' ||
    !('email' in user) ||
    typeof user.email !== 'string' ||
    !('firstName' in user) ||
    typeof user.firstName !== 'string' ||
    !('lastName' in user) ||
    typeof user.lastName !== 'string' ||
    !('role' in user) ||
    !['issuer', 'holder', 'verifier', 'admin'].includes(String(user.role)) ||
    !('institutionName' in user) ||
    !(typeof user.institutionName === 'string' || user.institutionName === null) ||
    !('isActive' in user) ||
    typeof user.isActive !== 'boolean' ||
    !('createdAt' in user) ||
    typeof user.createdAt !== 'string'
  ) {
    throw new Error('The account service returned an invalid user profile.')
  }

  return {
    id: user.id,
    clerkId: user.clerkId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role as UserProfile['role'],
    institutionName: user.institutionName,
    isActive: user.isActive,
    createdAt: user.createdAt,
  }
}

/** POST /api/auth/register — same body as the website. */
export async function registerUser(
  token: string,
  role: AccountRole,
  institutionName?: string,
): Promise<UserProfile> {
  const response = await apiRequest('/auth/register', token, {
    method: 'POST',
    body: JSON.stringify({
      role,
      ...(institutionName ? { institutionName } : {}),
    }),
  })
  return parseUserProfile(response)
}

/** GET /api/auth/me — the backend is the source of truth for role and activation. */
export async function getCurrentUser(token: string): Promise<UserProfile> {
  return parseUserProfile(await apiRequest('/auth/me', token))
}

/** Gets the active Clerk session token and loads its profile; always settles. */
export async function loadProfile(getToken: () => Promise<string | null>): Promise<UserProfile> {
  const token = await withTimeout(getToken(), REQUEST_TIMEOUT_MS, NO_RESPONSE_MESSAGE)
  if (!token) throw new Error('Unable to establish a secure session.')
  return getCurrentUser(token)
}

/**
 * Mobile equivalent of the website's dashboardForRole().
 * Admins have no mobile console, so they get `null` and a notice instead.
 */
export function dashboardForRole(role: UserProfile['role']): Href | null {
  switch (role) {
    case 'issuer':
      return '/(issuer)/dashboard'
    case 'verifier':
      return '/(verifier)'
    case 'holder':
      return '/(holder)'
    case 'admin':
      return null
  }
}

/**
 * Account settings API — mobile port of Website/src/utils/settingsApi.ts.
 * Same endpoints, so a change made in the app shows on the website and the
 * other way round (Backend/server/src/routes/settings.routes.ts).
 */
import { apiRequest } from '@/lib/auth/api'

export interface SettingsProfile {
  fullName: string
  email: string
  role: string
  institutionName: string | null
  /** data: URL as stored by the backend, or null. */
  avatarData: string | null
  twoFactorEnabled: boolean
}

export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type AvatarType = (typeof AVATAR_TYPES)[number]
/** Backend limit (express.raw limit "4mb"). */
export const MAX_AVATAR_BYTES = 4 * 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseProfile(response: unknown): SettingsProfile {
  const profile = isRecord(response) && isRecord(response.data) ? response.data.profile : null
  if (
    !isRecord(profile) ||
    typeof profile.fullName !== 'string' ||
    typeof profile.email !== 'string' ||
    typeof profile.role !== 'string' ||
    !(typeof profile.institutionName === 'string' || profile.institutionName === null) ||
    !(typeof profile.avatarData === 'string' || profile.avatarData === null) ||
    typeof profile.twoFactorEnabled !== 'boolean'
  ) {
    throw new Error('The settings service returned an invalid profile.')
  }
  return {
    fullName: profile.fullName,
    email: profile.email,
    role: profile.role,
    institutionName: profile.institutionName,
    avatarData: profile.avatarData,
    twoFactorEnabled: profile.twoFactorEnabled,
  }
}

/** GET /settings */
export async function getSettings(token: string): Promise<SettingsProfile> {
  return parseProfile(await apiRequest('/settings/', token))
}

/** PATCH /settings/profile. `institutionName` is only sent when given (issuer accounts). */
export async function updateProfile(token: string, fullName: string, institutionName?: string): Promise<SettingsProfile> {
  return parseProfile(await apiRequest('/settings/profile', token, {
    method: 'PATCH',
    body: JSON.stringify({ fullName, ...(institutionName ? { institutionName } : {}) }),
  }))
}

/** PUT /settings/avatar with the raw image bytes. Returns the stored data: URL. */
export async function uploadAvatar(token: string, fileUri: string, contentType: AvatarType): Promise<string> {
  const image = await (await fetch(fileUri)).blob()
  const response = await apiRequest('/settings/avatar', token, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: image,
  })
  const avatarData = isRecord(response) && isRecord(response.data) ? response.data.avatarData : null
  if (typeof avatarData !== 'string') {
    throw new Error('The settings service returned an invalid image response.')
  }
  return avatarData
}

/** DELETE /settings/avatar */
export async function removeAvatar(token: string): Promise<void> {
  await apiRequest('/settings/avatar', token, { method: 'DELETE' })
}

/** POST /settings/sessions/revoke-all — ends every Clerk session, including this one. */
export async function revokeAllSessions(token: string): Promise<void> {
  await apiRequest('/settings/sessions/revoke-all', token, { method: 'POST' })
}

/**
 * Same rule as the backend's profile schema: 3–200 characters and both a
 * first and last name. Returns an error message, or null when valid.
 */
export function validateFullName(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter your full name.'
  if (trimmed.length < 3 || trimmed.split(/\s+/).filter(Boolean).length < 2) return 'Enter both a first and last name.'
  if (trimmed.length > 200) return 'Full name must be 200 characters or fewer.'
  return null
}

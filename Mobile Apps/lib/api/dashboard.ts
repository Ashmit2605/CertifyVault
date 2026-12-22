/**
 * Data behind the Overview and Settings screens, from the same endpoints the
 * website uses:
 *   Issuer stats     — Website/src/utils/certificateApi.ts getIssuerCertificateStats
 *   Holder wallet    — Website/src/utils/holderApi.ts getHolderCredentials
 *   Holder passkeys  — Website/src/utils/passkeyApi.ts listPasskeys / revokePasskey
 */
import { apiRequest } from '@/lib/auth/api'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function dataOf(response: unknown, service: string): Record<string, unknown> {
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error(`The ${service} service returned an invalid response.`)
  }
  return response.data
}

// ── Issuer ────────────────────────────────────────────────────────────────

export interface IssuerCertificateStats {
  total: number
  issued: number
  pendingRegistration: number
  failedRegistration: number
  revoked: number
  issuedThisMonth: number
}

const STAT_KEYS = ['total', 'issued', 'pendingRegistration', 'failedRegistration', 'revoked', 'issuedThisMonth'] as const

/** GET /issuer/dashboard/stats */
export async function getIssuerCertificateStats(token: string): Promise<IssuerCertificateStats> {
  const stats = dataOf(await apiRequest('/issuer/dashboard/stats', token), 'issuer').stats
  if (!isRecord(stats) || STAT_KEYS.some(key => typeof stats[key] !== 'number')) {
    throw new Error('The issuer service returned invalid dashboard statistics.')
  }
  return Object.fromEntries(STAT_KEYS.map(key => [key, stats[key] as number])) as unknown as IssuerCertificateStats
}

// ── Holder ────────────────────────────────────────────────────────────────

/** Wallet entry. `status` is the certificate status (issued, revoked, …). */
export interface WalletCredential {
  claimId: number
  certificateId: string
  certificateNumber: string | null
  title: string
  course: string
  certificateType: string
  issueDate: string | null
  status: string
  institutionName: string | null
}

/** GET /holder/credentials — newest claim first. */
export async function getHolderCredentials(token: string): Promise<WalletCredential[]> {
  const list = dataOf(await apiRequest('/holder/credentials', token), 'credential').credentials
  if (!Array.isArray(list)) throw new Error('The wallet returned an invalid credential list.')
  return list.map(item => {
    if (
      !isRecord(item) ||
      typeof item.claimId !== 'number' ||
      typeof item.certificateId !== 'string' ||
      typeof item.title !== 'string' ||
      typeof item.course !== 'string' ||
      typeof item.status !== 'string'
    ) {
      throw new Error('The wallet returned an invalid credential.')
    }
    return {
      claimId: item.claimId,
      certificateId: item.certificateId,
      certificateNumber: typeof item.certificateNumber === 'string' ? item.certificateNumber : null,
      title: item.title,
      course: item.course,
      certificateType: typeof item.certificateType === 'string' ? item.certificateType : 'Other',
      issueDate: typeof item.issueDate === 'string' ? item.issueDate : null,
      status: item.status,
      institutionName: typeof item.institutionName === 'string' ? item.institutionName : null,
    }
  })
}

export interface PasskeyRecord {
  id: number
  deviceName: string | null
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

/** GET /holder/passkeys */
export async function listPasskeys(token: string): Promise<PasskeyRecord[]> {
  const list = dataOf(await apiRequest('/holder/passkeys', token), 'passkey').authenticators
  if (!Array.isArray(list)) throw new Error('The passkey service returned an invalid authenticator list.')
  return list.map(item => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'number' ||
      !(typeof item.deviceName === 'string' || item.deviceName === null) ||
      typeof item.createdAt !== 'string' ||
      !(typeof item.lastUsedAt === 'string' || item.lastUsedAt === null) ||
      !(typeof item.revokedAt === 'string' || item.revokedAt === null)
    ) {
      throw new Error('The passkey service returned an invalid authenticator.')
    }
    return { id: item.id, deviceName: item.deviceName, createdAt: item.createdAt, lastUsedAt: item.lastUsedAt, revokedAt: item.revokedAt }
  })
}

/** DELETE /holder/passkeys/:id */
export async function revokePasskey(token: string, id: number): Promise<void> {
  await apiRequest(`/holder/passkeys/${id}`, token, { method: 'DELETE' })
}

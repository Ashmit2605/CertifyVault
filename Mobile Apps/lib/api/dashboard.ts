/**
 * Data behind the Overview and Settings screens, from the same endpoints the
 * website uses:
 *   Issuer stats     — Website/src/utils/certificateApi.ts getIssuerCertificateStats
 *   Holder wallet    — Website/src/utils/holderApi.ts getHolderCredentials
 *   Holder passkeys  — Website/src/utils/passkeyApi.ts listPasskeys / revokePasskey
 */
import { apiRequest } from '@/lib/auth/api'
import { apiBaseUrl } from '@/lib/auth/config'
import * as FileSystem from 'expo-file-system/legacy'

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
  claimedAt?: string | null
  status: string
  institutionName: string | null
}

export interface WalletCredentialDetail {
  claimId: number
  certificate: {
    certificateId: string
    certificateNumber: string | null
    studentName: string
    course: string
    certificateType: string
    title: string
    grade: string | null
    issueDate: string | null
    expiryDate: string | null
    status: string
    certificateHash: string
    blockchainTxHash: string | null
    blockchainNetwork: string | null
    blockchainBlockNumber: string | null
    registrationStatus: string
    revocationStatus: string
    revocationReason: string | null
    issuedAt: string | null
  }
  institutionName: string | null
  sharing: {
    visibility: 'public' | 'unlisted' | 'private'
    pdfDownloadPolicy: 'private' | 'link' | 'public'
    showRecipientName: boolean
    allowStructuredExport: boolean
  } | null
  structuredCredentialAvailable: boolean
}

export type CredentialVisibility = 'public' | 'unlisted' | 'private'
export type PdfDownloadPolicy = 'private' | 'link' | 'public'

export interface CredentialSharingSettings {
  visibility: CredentialVisibility
  pdfDownloadPolicy: PdfDownloadPolicy
  showRecipientName: boolean
  allowStructuredExport: boolean
}

export interface CredentialShareLink {
  id: number
  allowPdfDownload: boolean
  expiresAt: string
  revokedAt: string | null
  createdAt: string
  url?: string
}

export interface CreatedCredentialShareLink {
  id: number
  url: string
  expiresAt: string
  allowPdfDownload: boolean
  createdAt: string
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
      !(typeof item.claimedAt === 'string' || item.claimedAt === null) ||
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
      claimedAt: item.claimedAt,
      status: item.status,
      institutionName: typeof item.institutionName === 'string' ? item.institutionName : null,
    }
  })
}

/** GET /holder/credentials/:certificateId */
export async function getHolderCredentialDetail(token: string, certificateId: string): Promise<WalletCredentialDetail> {
  const data = dataOf(
    await apiRequest(`/holder/credentials/${encodeURIComponent(certificateId)}`, token),
    'credential',
  )
  if (!isRecord(data.credential) || !isRecord(data.credential.certificate)) {
    throw new Error('The wallet returned an invalid credential detail.')
  }

  const credentialRecord = data.credential
  const credential = credentialRecord
  const certificateRecord = credentialRecord.certificate
  if (!isRecord(certificateRecord)) {
    throw new Error('The wallet returned an invalid certificate detail.')
  }
  const certificate = certificateRecord
  if (
    typeof certificate.certificateId !== 'string'
    || typeof certificate.studentName !== 'string'
    || typeof certificate.course !== 'string'
    || typeof certificate.certificateType !== 'string'
    || typeof certificate.title !== 'string'
    || typeof certificate.status !== 'string'
  ) {
    throw new Error('The wallet returned an invalid certificate detail.')
  }

  const nullableString = (value: unknown) => typeof value === 'string' ? value : null
  let sharing: WalletCredentialDetail['sharing'] = null
  if (credential.sharing !== null) {
    if (!isRecord(credential.sharing)) {
      throw new Error('The wallet returned invalid sharing settings.')
    }
    const visibility = credential.sharing.visibility
    const pdfDownloadPolicy = credential.sharing.pdfDownloadPolicy
    if (
      (visibility !== 'public' && visibility !== 'unlisted' && visibility !== 'private')
      || (pdfDownloadPolicy !== 'private' && pdfDownloadPolicy !== 'link' && pdfDownloadPolicy !== 'public')
      || typeof credential.sharing.showRecipientName !== 'boolean'
      || typeof credential.sharing.allowStructuredExport !== 'boolean'
    ) {
      throw new Error('The wallet returned invalid sharing settings.')
    }
    sharing = {
      visibility,
      pdfDownloadPolicy,
      showRecipientName: credential.sharing.showRecipientName,
      allowStructuredExport: credential.sharing.allowStructuredExport,
    }
  }

  return {
    claimId: typeof credential.claimId === 'number' ? credential.claimId : 0,
    certificate: {
      certificateId: certificate.certificateId,
      certificateNumber: nullableString(certificate.certificateNumber),
      studentName: certificate.studentName,
      course: certificate.course,
      certificateType: certificate.certificateType,
      title: certificate.title,
      grade: nullableString(certificate.grade),
      issueDate: nullableString(certificate.issueDate),
      expiryDate: nullableString(certificate.expiryDate),
      status: certificate.status,
      certificateHash: typeof certificate.certificateHash === 'string' ? certificate.certificateHash : '',
      blockchainTxHash: nullableString(certificate.blockchainTxHash),
      blockchainNetwork: nullableString(certificate.blockchainNetwork),
      blockchainBlockNumber: nullableString(certificate.blockchainBlockNumber),
      registrationStatus: typeof certificate.registrationStatus === 'string' ? certificate.registrationStatus : 'unknown',
      revocationStatus: typeof certificate.revocationStatus === 'string' ? certificate.revocationStatus : 'unknown',
      revocationReason: nullableString(certificate.revocationReason),
      issuedAt: nullableString(certificate.issuedAt),
    },
    institutionName: typeof credential.institutionName === 'string' ? credential.institutionName : null,
    sharing,
    structuredCredentialAvailable: credential.structuredCredentialAvailable === true,
  }
}

export async function getHolderSharingSettings(
  token: string,
  certificateId: string,
): Promise<CredentialSharingSettings> {
  const data = dataOf(
    await apiRequest(`/holder/credentials/${encodeURIComponent(certificateId)}/sharing`, token),
    'sharing',
  )
  if (!isRecord(data.credential)) throw new Error('The sharing service returned invalid credential details.')
  if (data.credential.sharing === null) return {
    visibility: 'unlisted',
    pdfDownloadPolicy: 'private',
    showRecipientName: false,
    allowStructuredExport: true,
  }
  if (!isRecord(data.credential.sharing)) throw new Error('The sharing service returned invalid settings.')
  const settings = data.credential.sharing
  if (
    (settings.visibility !== 'public' && settings.visibility !== 'unlisted' && settings.visibility !== 'private')
    || (settings.pdfDownloadPolicy !== 'private' && settings.pdfDownloadPolicy !== 'link' && settings.pdfDownloadPolicy !== 'public')
    || typeof settings.showRecipientName !== 'boolean'
    || typeof settings.allowStructuredExport !== 'boolean'
  ) {
    throw new Error('The sharing service returned invalid settings.')
  }
  return {
    visibility: settings.visibility,
    pdfDownloadPolicy: settings.pdfDownloadPolicy,
    showRecipientName: settings.showRecipientName,
    allowStructuredExport: settings.allowStructuredExport,
  }
}

export async function updateHolderSharingSettings(
  token: string,
  certificateId: string,
  settings: CredentialSharingSettings,
): Promise<CredentialSharingSettings> {
  const data = dataOf(
    await apiRequest(`/holder/credentials/${encodeURIComponent(certificateId)}/sharing`, token, {
      method: 'PATCH',
      body: JSON.stringify(settings),
    }),
    'sharing',
  )
  if (!isRecord(data.settings)) throw new Error('The sharing service returned invalid settings.')
  const value = data.settings
  if (
    (value.visibility !== 'public' && value.visibility !== 'unlisted' && value.visibility !== 'private')
    || (value.pdfDownloadPolicy !== 'private' && value.pdfDownloadPolicy !== 'link' && value.pdfDownloadPolicy !== 'public')
    || typeof value.showRecipientName !== 'boolean'
    || typeof value.allowStructuredExport !== 'boolean'
  ) {
    throw new Error('The sharing service returned invalid settings.')
  }
  return {
    visibility: value.visibility,
    pdfDownloadPolicy: value.pdfDownloadPolicy,
    showRecipientName: value.showRecipientName,
    allowStructuredExport: value.allowStructuredExport,
  }
}

export async function getHolderShareLinks(
  token: string,
  certificateId: string,
): Promise<CredentialShareLink[]> {
  const data = dataOf(
    await apiRequest(`/holder/credentials/${encodeURIComponent(certificateId)}/share-links`, token),
    'share link',
  )
  if (!Array.isArray(data.links)) throw new Error('The share service returned an invalid link list.')
  return data.links.map(item => {
    if (
      !isRecord(item)
      || typeof item.id !== 'number'
      || typeof item.allowPdfDownload !== 'boolean'
      || typeof item.expiresAt !== 'string'
      || !(typeof item.revokedAt === 'string' || item.revokedAt === null)
      || typeof item.createdAt !== 'string'
    ) {
      throw new Error('The share service returned an invalid link.')
    }
    return {
      id: item.id,
      allowPdfDownload: item.allowPdfDownload,
      expiresAt: item.expiresAt,
      revokedAt: item.revokedAt,
      createdAt: item.createdAt,
    }
  })
}

export async function createHolderShareLink(
  token: string,
  certificateId: string,
  expiresInDays: number,
  allowPdfDownload: boolean,
): Promise<CreatedCredentialShareLink> {
  const data = dataOf(
    await apiRequest(`/holder/credentials/${encodeURIComponent(certificateId)}/share-links`, token, {
      method: 'POST',
      body: JSON.stringify({ expiresInDays, allowPdfDownload }),
    }),
    'share link',
  )
  if (!isRecord(data.link)) throw new Error('The share service returned an invalid created link.')
  const link = data.link
  if (
    typeof link.id !== 'number'
    || typeof link.url !== 'string'
    || typeof link.expiresAt !== 'string'
    || typeof link.allowPdfDownload !== 'boolean'
  ) {
    throw new Error('The share service returned an invalid created link.')
  }
  return {
    id: link.id,
    url: link.url,
    expiresAt: link.expiresAt,
    allowPdfDownload: link.allowPdfDownload,
    createdAt: new Date().toISOString(),
  }
}

export async function revokeHolderShareLink(
  token: string,
  certificateId: string,
  linkId: number,
): Promise<void> {
  await apiRequest(
    `/holder/credentials/${encodeURIComponent(certificateId)}/share-links/${linkId}`,
    token,
    { method: 'DELETE' },
  )
}

export type PdfDestination = 'cache' | 'documents'

/** Download and validate the authenticated original PDF from the holder endpoint. */
export async function downloadHolderCertificatePdf(
  token: string,
  certificateId: string,
  destination: PdfDestination = 'cache',
): Promise<string> {
  if (!FileSystem.cacheDirectory && !FileSystem.documentDirectory) {
    throw new Error('File storage is unavailable on this device.')
  }
  const baseDirectory = destination === 'documents' ? FileSystem.documentDirectory : FileSystem.cacheDirectory
  if (!baseDirectory) throw new Error('File storage is unavailable on this device.')

  const safeId = certificateId.replace(/[^A-Za-z0-9_-]/g, '_')
  const fileUri = `${baseDirectory}${safeId}.pdf`
  const result = await FileSystem.downloadAsync(
    `${apiBaseUrl}/holder/credentials/${encodeURIComponent(certificateId)}/pdf`,
    fileUri,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/pdf',
      },
    },
  )

  if (result.status < 200 || result.status >= 300) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw new Error(result.status === 403
      ? 'The original PDF is not available for this credential.'
      : result.status === 404
        ? 'The original certificate PDF was not found.'
        : 'The certificate PDF could not be downloaded.')
  }

  const info = await FileSystem.getInfoAsync(fileUri)
  if (!info.exists || info.isDirectory || info.size <= 0) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw new Error('The downloaded certificate PDF is empty.')
  }

  const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: FileSystem.EncodingType.Base64 })
  if (!base64.startsWith('JVBER')) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw new Error('The certificate service did not return a valid PDF.')
  }
  return fileUri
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

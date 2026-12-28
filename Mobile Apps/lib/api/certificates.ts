import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { apiBaseUrl } from '@/lib/auth/config'
import { apiRequest } from '@/lib/auth/api'

export type CertificateStatus =
  | 'pending_registration'
  | 'issued'
  | 'registration_failed'
  | 'revocation_pending'
  | 'revoked'
  | 'expired'

export interface CertificateRecord {
  id: number
  certificateId: string
  certificateNumber: string | null
  studentName: string
  course: string
  certificateType: string
  title: string
  grade: string | null
  issueDate: string | null
  expiryDate: string | null
  status: CertificateStatus
  certificateHash: string
  blockchainTxHash: string | null
  blockchainNetwork: string | null
  contractAddress: string | null
  blockchainBlockNumber: string | null
  registrationStatus: 'not_submitted' | 'submitted' | 'confirmed' | 'failed'
  revocationStatus: 'not_submitted' | 'submitted' | 'confirmed' | 'failed'
  revocationReason: string | null
  verificationUrl: string | null
  issuedAt: string | null
}

export interface CertificateListResult {
  certificates: CertificateRecord[]
  pagination: { page: number; pageSize: number; total: number }
}

type CertificateListOptions = {
  search: string
  status: CertificateStatus | 'all'
  page: number
  pageSize: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function dataOf(response: unknown): Record<string, unknown> {
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The certificate service returned an invalid response.')
  }
  return response.data
}

function nullableString(record: Record<string, unknown>, key: string): string | null {
  const value = key in record ? record[key] : null
  if (value !== null && typeof value !== 'string') {
    throw new Error('The certificate service returned invalid certificate data.')
  }
  return value
}

function parseCertificate(value: unknown): CertificateRecord {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.certificateId !== 'string' ||
    typeof value.studentName !== 'string' ||
    typeof value.course !== 'string' ||
    typeof value.certificateType !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.status !== 'string' ||
    !['pending_registration', 'issued', 'registration_failed', 'revocation_pending', 'revoked', 'expired'].includes(value.status) ||
    typeof value.certificateHash !== 'string' ||
    typeof value.registrationStatus !== 'string' ||
    !['not_submitted', 'submitted', 'confirmed', 'failed'].includes(value.registrationStatus)
  ) {
    throw new Error('The certificate service returned an invalid certificate.')
  }

  const revocationStatus = nullableString(value, 'revocationStatus')
  if (
    revocationStatus !== 'not_submitted' &&
    revocationStatus !== 'submitted' &&
    revocationStatus !== 'confirmed' &&
    revocationStatus !== 'failed'
  ) {
    throw new Error('The certificate service returned an invalid revocation status.')
  }

  return {
    id: value.id,
    certificateId: value.certificateId,
    certificateNumber: nullableString(value, 'certificateNumber'),
    studentName: value.studentName,
    course: value.course,
    certificateType: value.certificateType,
    title: value.title,
    grade: nullableString(value, 'grade'),
    issueDate: nullableString(value, 'issueDate'),
    expiryDate: nullableString(value, 'expiryDate'),
    status: value.status as CertificateStatus,
    certificateHash: value.certificateHash,
    blockchainTxHash: nullableString(value, 'blockchainTxHash'),
    blockchainNetwork: nullableString(value, 'blockchainNetwork'),
    contractAddress: nullableString(value, 'contractAddress'),
    blockchainBlockNumber: nullableString(value, 'blockchainBlockNumber'),
    registrationStatus: value.registrationStatus as CertificateRecord['registrationStatus'],
    revocationStatus,
    revocationReason: nullableString(value, 'revocationReason'),
    verificationUrl: nullableString(value, 'verificationUrl'),
    issuedAt: nullableString(value, 'issuedAt'),
  }
}

export async function listCertificates(
  token: string,
  options: CertificateListOptions,
): Promise<CertificateListResult> {
  const query = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  })
  if (options.search) query.set('search', options.search)
  if (options.status !== 'all') query.set('status', options.status)

  const data = dataOf(await apiRequest(`/certificates?${query.toString()}`, token))
  if (!Array.isArray(data.certificates) || !isRecord(data.pagination)) {
    throw new Error('The certificate service returned an invalid certificate list.')
  }

  const { page, pageSize, total } = data.pagination
  if (
    typeof page !== 'number' ||
    typeof pageSize !== 'number' ||
    typeof total !== 'number'
  ) {
    throw new Error('The certificate service returned invalid pagination.')
  }

  return {
    certificates: data.certificates.map(parseCertificate),
    pagination: { page, pageSize, total },
  }
}

export async function listAllCertificatesByStatus(
  token: string,
  status: CertificateStatus,
  search = '',
): Promise<CertificateRecord[]> {
  const certificates: CertificateRecord[] = []
  let page = 1
  let total = 0

  do {
    const result = await listCertificates(token, { search, status, page, pageSize: 100 })
    total = result.pagination.total
    if (result.certificates.length === 0) break
    certificates.push(...result.certificates)
    page += 1
  } while (certificates.length < total)

  return certificates
}

export async function getCertificate(token: string, certificateId: string): Promise<CertificateRecord> {
  const data = dataOf(await apiRequest(`/certificates/${encodeURIComponent(certificateId)}`, token))
  return parseCertificate(data.certificate)
}

export async function retryRegistration(token: string, certificateId: string): Promise<CertificateRecord> {
  const data = dataOf(await apiRequest(
    `/certificates/${encodeURIComponent(certificateId)}/registration/retry`,
    token,
    { method: 'POST' },
  ))
  return parseCertificate(data.certificate)
}

export async function revokeCertificate(
  token: string,
  certificateId: string,
  reason: string,
): Promise<CertificateRecord> {
  const data = dataOf(await apiRequest(
    `/certificates/${encodeURIComponent(certificateId)}/revoke`,
    token,
    { method: 'POST', body: JSON.stringify({ reason }) },
  ))
  return parseCertificate(data.certificate)
}

export async function retryRevocation(token: string, certificateId: string): Promise<CertificateRecord> {
  const data = dataOf(await apiRequest(
    `/certificates/${encodeURIComponent(certificateId)}/revoke/retry`,
    token,
    { method: 'POST' },
  ))
  return parseCertificate(data.certificate)
}

function serverErrorMessage(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body)
    if (isRecord(parsed) && typeof parsed.message === 'string') return parsed.message
  } catch {
    return null
  }
  return null
}

export async function downloadAndShareCertificatePdf(
  token: string,
  certificateId: string,
): Promise<string> {
  if (!FileSystem.documentDirectory) {
    throw new Error('Document storage is unavailable on this device.')
  }

  const directory = `${FileSystem.documentDirectory}certificates/`
  const directoryInfo = await FileSystem.getInfoAsync(directory)
  if (!directoryInfo.exists) {
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true })
  }

  const safeId = certificateId.replace(/[^a-zA-Z0-9._-]/g, '_')
  const fileUri = `${directory}${safeId}.pdf`
  const existingFile = await FileSystem.getInfoAsync(fileUri)
  if (existingFile.exists) await FileSystem.deleteAsync(fileUri)

  let result: FileSystem.FileSystemDownloadResult
  try {
    result = await FileSystem.downloadAsync(
      `${apiBaseUrl}/certificates/${encodeURIComponent(certificateId)}/download`,
      fileUri,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' } },
    )
  } catch (error) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw error
  }

  if (result.status < 200 || result.status >= 300) {
    const body = await FileSystem.readAsStringAsync(result.uri).catch(() => '')
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined)
    throw new Error(
      serverErrorMessage(body) ??
        (result.status === 401
          ? 'Your session expired. Sign in again to download this certificate.'
          : result.status === 403
            ? 'You do not have permission to download this certificate.'
            : result.status === 404
              ? 'This certificate PDF is no longer available.'
              : 'Certificate download failed.'),
    )
  }

  const fileInfo = await FileSystem.getInfoAsync(result.uri)
  if (!fileInfo.exists || fileInfo.isDirectory || !fileInfo.size || fileInfo.size < 1) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true })
    throw new Error('The certificate download was empty or incomplete.')
  }

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('The PDF was saved, but sharing is not available on this device.')
  }
  await Sharing.shareAsync(result.uri, {
    mimeType: 'application/pdf',
    dialogTitle: `Share ${certificateId}.pdf`,
    UTI: 'com.adobe.pdf',
  })
  return result.uri
}

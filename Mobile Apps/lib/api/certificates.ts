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

export interface CertificateIssueInput {
  studentName: string
  certificateNumber: string | null
  certificateType: string
  title: string
  course: string
  grade: string | null
  issueDate: string
  expiryDate: string | null
  recipientDetails?: {
    email: string | null
    institutionReference: string | null
    contactVerified: boolean
    contactVerificationEvidence?: string
  }
  templateId?: number | null
  templateVersionId?: number | null
  templateValues?: Record<string, string>
}

export interface BulkImportDocument {
  id: number
  rowNumber: number
  status: string
  error: string | null
  certificateId: string | null
}

export type BulkConsolidationStatus = 'pending' | 'processing' | 'completed' | 'failed'

export interface BatchConsolidationSummary {
  jobId: number
  batchStatus: 'queued' | 'processing' | 'completed' | 'completed_with_errors' | 'failed'
  totalDocuments: number
  completedDocuments: number
  failedDocuments: number
  consolidationStatus: BulkConsolidationStatus
  filename: string | null
  fileSize: number | null
  pageCount: number | null
  error: string | null
  createdAt: string
  consolidatedAt: string | null
  canDownload: boolean
  canRetry: boolean
}

export interface BulkImportJob {
  id: number
  status: BatchConsolidationSummary['batchStatus']
  totalDocuments: number
  completedDocuments: number
  failedDocuments: number
  consolidation?: BatchConsolidationSummary
  documents: BulkImportDocument[]
}

export interface ActiveBulkImportJob {
  id: number
  status: string
  totalDocuments: number
  completedDocuments: number
  failedDocuments: number
  createdAt: string
}

export type AnalyticsDays = 7 | 30 | 90 | 365

export interface AnalyticsData {
  window: { days: number; unit: string; from: string; to: string }
  issuanceTrend: { bucket: string; value: number }[]
  revocationTrend: { bucket: string; value: number }[]
  claimTrend: { bucket: string; claimed: number; requested: number; rejected: number }[]
  typeBreakdown: { type: string; count: number }[]
  statusBreakdown: { status: string; count: number }[]
  blockchain: { confirmed: number; submitted: number; failed: number; notSubmitted: number }
}

export interface CertificateAuditRecord {
  id: number
  certificateId: string
  action: string
  metadata: Record<string, unknown> | null
  createdAt: string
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

export async function issueCertificate(
  token: string,
  input: CertificateIssueInput,
): Promise<CertificateRecord> {
  const data = dataOf(await apiRequest('/certificates/issue', token, {
    method: 'POST',
    body: JSON.stringify(input),
  }))
  return parseCertificate(data.certificate)
}

export async function queueIssuerClaimInvitation(token: string, certificateId: string): Promise<void> {
  await apiRequest(`/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`, token, {
    method: 'POST',
  })
}

export async function listActiveBulkImportJobs(token: string): Promise<ActiveBulkImportJob[]> {
  const data = dataOf(await apiRequest('/issuer/import-jobs', token))
  if (!Array.isArray(data.jobs)) throw new Error('The issuer service returned an invalid active job list.')
  return data.jobs.map((job: unknown) => {
    if (
      !isRecord(job) ||
      typeof job.id !== 'number' ||
      typeof job.status !== 'string' ||
      typeof job.totalDocuments !== 'number' ||
      typeof job.completedDocuments !== 'number' ||
      typeof job.failedDocuments !== 'number' ||
      typeof job.createdAt !== 'string'
    ) {
      throw new Error('The issuer service returned an invalid active job.')
    }
    return {
      id: job.id,
      status: job.status,
      totalDocuments: job.totalDocuments,
      completedDocuments: job.completedDocuments,
      failedDocuments: job.failedDocuments,
      createdAt: job.createdAt,
    }
  })
}

export async function createBulkImportJob(
  token: string,
  idempotencyKey: string,
  rows: Record<string, string | null>[],
): Promise<BulkImportJob> {
  const data = dataOf(await apiRequest('/issuer/import-jobs', token, {
    method: 'POST',
    body: JSON.stringify({ idempotencyKey, rows }),
  }))
  return parseBulkImportJob(data.job)
}

export async function getBulkImportJob(token: string, jobId: number): Promise<BulkImportJob> {
  const data = dataOf(await apiRequest(`/issuer/import-jobs/${jobId}`, token))
  return parseBulkImportJob(data.job)
}

export async function listBulkImportHistory(
  token: string,
  limit = 20,
): Promise<BatchConsolidationSummary[]> {
  const data = dataOf(await apiRequest(`/issuer/import-jobs/history?limit=${limit}`, token))
  if (!Array.isArray(data.batches)) throw new Error('The issuer service returned invalid batch history.')
  return data.batches.map(parseBatchConsolidationSummary)
}

export async function getBulkConsolidationStatus(
  token: string,
  jobId: number,
): Promise<BatchConsolidationSummary> {
  const data = dataOf(await apiRequest(`/issuer/import-jobs/${jobId}/consolidation`, token))
  return parseBatchConsolidationSummary(data.consolidation)
}

export async function retryBulkConsolidation(
  token: string,
  jobId: number,
): Promise<{ alreadyCompleted: boolean; consolidation: BatchConsolidationSummary }> {
  const data = dataOf(await apiRequest(`/issuer/import-jobs/${jobId}/consolidation/retry`, token, {
    method: 'POST',
  }))
  if (typeof data.alreadyCompleted !== 'boolean') {
    throw new Error('The issuer service returned an invalid consolidation retry response.')
  }
  return {
    alreadyCompleted: data.alreadyCompleted,
    consolidation: parseBatchConsolidationSummary(data.consolidation),
  }
}

function parseBatchConsolidationSummary(value: unknown): BatchConsolidationSummary {
  if (
    !isRecord(value) ||
    typeof value.jobId !== 'number' ||
    typeof value.batchStatus !== 'string' ||
    !['queued', 'processing', 'completed', 'completed_with_errors', 'failed'].includes(value.batchStatus) ||
    typeof value.totalDocuments !== 'number' ||
    typeof value.completedDocuments !== 'number' ||
    typeof value.failedDocuments !== 'number' ||
    typeof value.consolidationStatus !== 'string' ||
    !['pending', 'processing', 'completed', 'failed'].includes(value.consolidationStatus) ||
    typeof value.createdAt !== 'string' ||
    typeof value.canDownload !== 'boolean' ||
    typeof value.canRetry !== 'boolean'
  ) {
    throw new Error('The issuer service returned invalid consolidation details.')
  }
  const optionalString = (key: string) => {
    const item = value[key]
    if (item !== undefined && item !== null && typeof item !== 'string') {
      throw new Error('The issuer service returned invalid consolidation details.')
    }
    return typeof item === 'string' ? item : null
  }
  const optionalNumber = (key: string) => {
    const item = value[key]
    if (item !== undefined && item !== null && typeof item !== 'number') {
      throw new Error('The issuer service returned invalid consolidation details.')
    }
    return typeof item === 'number' ? item : null
  }
  return {
    jobId: value.jobId,
    batchStatus: value.batchStatus as BatchConsolidationSummary['batchStatus'],
    totalDocuments: value.totalDocuments,
    completedDocuments: value.completedDocuments,
    failedDocuments: value.failedDocuments,
    consolidationStatus: value.consolidationStatus as BulkConsolidationStatus,
    filename: optionalString('filename'),
    fileSize: optionalNumber('fileSize'),
    pageCount: optionalNumber('pageCount'),
    error: optionalString('error'),
    createdAt: value.createdAt,
    consolidatedAt: optionalString('consolidatedAt'),
    canDownload: value.canDownload,
    canRetry: value.canRetry,
  }
}

function parseBulkImportJob(value: unknown): BulkImportJob {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.status !== 'string' ||
    !['queued', 'processing', 'completed', 'completed_with_errors', 'failed'].includes(value.status) ||
    typeof value.totalDocuments !== 'number' ||
    typeof value.completedDocuments !== 'number' ||
    typeof value.failedDocuments !== 'number' ||
    !Array.isArray(value.documents)
  ) {
    throw new Error('The issuer service returned invalid bulk-job details.')
  }
  const documents = value.documents.map((document: unknown): BulkImportDocument => {
    if (
      !isRecord(document) ||
      typeof document.id !== 'number' ||
      typeof document.rowNumber !== 'number' ||
      typeof document.status !== 'string' ||
      (typeof document.error !== 'string' && document.error !== null) ||
      (typeof document.certificateId !== 'string' && document.certificateId !== null)
    ) {
      throw new Error('The issuer service returned an invalid bulk-job row.')
    }
    return {
      id: document.id,
      rowNumber: document.rowNumber,
      status: document.status,
      error: document.error,
      certificateId: document.certificateId,
    }
  })
  const consolidation = value.consolidation == null
    ? undefined
    : parseBatchConsolidationSummary(value.consolidation)
  return {
    id: value.id,
    status: value.status as BulkImportJob['status'],
    totalDocuments: value.totalDocuments,
    completedDocuments: value.completedDocuments,
    failedDocuments: value.failedDocuments,
    ...(consolidation ? { consolidation } : {}),
    documents,
  }
}

export async function downloadAndShareConsolidatedBatchPdf(
  token: string,
  batch: BatchConsolidationSummary,
): Promise<string> {
  if (!FileSystem.documentDirectory) throw new Error('Document storage is unavailable on this device.')
  const directory = `${FileSystem.documentDirectory}certificates/`
  const directoryInfo = await FileSystem.getInfoAsync(directory)
  if (!directoryInfo.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true })
  const safeName = (batch.filename ?? `certifyvault-batch-${batch.jobId}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_')
  const fileUri = `${directory}${safeName}`
  const existing = await FileSystem.getInfoAsync(fileUri)
  if (existing.exists) await FileSystem.deleteAsync(fileUri)
  const result = await FileSystem.downloadAsync(
    `${apiBaseUrl}/issuer/import-jobs/${batch.jobId}/consolidated/download`,
    fileUri,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' } },
  )
  if (result.status < 200 || result.status >= 300) {
    const body = await FileSystem.readAsStringAsync(result.uri).catch(() => '')
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined)
    throw new Error(serverErrorMessage(body) ?? 'Consolidated PDF download failed.')
  }
  const info = await FileSystem.getInfoAsync(result.uri)
  const header = info.exists && !info.isDirectory
    ? await FileSystem.readAsStringAsync(result.uri, { encoding: FileSystem.EncodingType.Base64 })
    : ''
  if (!info.exists || info.isDirectory || !info.size || !header.startsWith('JVBER')) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined)
    throw new Error('The issuer service did not return a valid PDF.')
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('The PDF was saved, but sharing is not available on this device.')
  await Sharing.shareAsync(result.uri, {
    mimeType: 'application/pdf',
    dialogTitle: safeName,
    UTI: 'com.adobe.pdf',
  })
  return result.uri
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

export async function downloadCertificatePdfForPreview(
  token: string,
  certificateId: string,
): Promise<string> {
  if (!FileSystem.documentDirectory) throw new Error('Document storage is unavailable on this device.')
  const directory = `${FileSystem.documentDirectory}certificates/`
  const directoryInfo = await FileSystem.getInfoAsync(directory)
  if (!directoryInfo.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true })
  const safeId = certificateId.replace(/[^a-zA-Z0-9._-]/g, '_')
  const fileUri = `${directory}preview-${safeId}.pdf`
  const existing = await FileSystem.getInfoAsync(fileUri)
  if (existing.exists) await FileSystem.deleteAsync(fileUri)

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
    throw new Error(serverErrorMessage(body) ?? 'The certificate PDF could not be opened.')
  }
  const info = await FileSystem.getInfoAsync(result.uri)
  const base64 = info.exists && !info.isDirectory
    ? await FileSystem.readAsStringAsync(result.uri, { encoding: FileSystem.EncodingType.Base64 })
    : ''
  if (!info.exists || info.isDirectory || !info.size || !base64.startsWith('JVBER')) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined)
    throw new Error('The certificate service did not return a valid PDF.')
  }
  return result.uri
}

function parseAnalyticsTypeBreakdown(value: unknown): AnalyticsData['typeBreakdown'] {
  if (!Array.isArray(value)) throw new Error('The analytics service returned an invalid response.')
  return value.map(item => {
    if (!isRecord(item) || typeof item.type !== 'string' || typeof item.count !== 'number') {
      throw new Error('The analytics service returned invalid breakdown data.')
    }
    return { type: item.type, count: item.count }
  })
}

function parseAnalyticsStatusBreakdown(value: unknown): AnalyticsData['statusBreakdown'] {
  if (!Array.isArray(value)) throw new Error('The analytics service returned an invalid response.')
  return value.map(item => {
    if (!isRecord(item) || typeof item.status !== 'string' || typeof item.count !== 'number') {
      throw new Error('The analytics service returned invalid breakdown data.')
    }
    return { status: item.status, count: item.count }
  })
}

function parseAnalyticsTrend(value: unknown): { bucket: string; value: number }[] {
  if (!Array.isArray(value)) throw new Error('The analytics service returned an invalid trend.')
  return value.map(item => {
    if (!isRecord(item) || typeof item.bucket !== 'string' || typeof item.value !== 'number') {
      throw new Error('The analytics service returned invalid trend data.')
    }
    return { bucket: item.bucket, value: item.value }
  })
}

export async function getIssuerAnalytics(token: string, days: AnalyticsDays): Promise<AnalyticsData> {
  const data = dataOf(await apiRequest(`/issuer/analytics?days=${days}`, token))
  if (
    !isRecord(data.window) ||
    typeof data.window.days !== 'number' ||
    typeof data.window.unit !== 'string' ||
    typeof data.window.from !== 'string' ||
    typeof data.window.to !== 'string' ||
    !isRecord(data.blockchain) ||
    typeof data.blockchain.confirmed !== 'number' ||
    typeof data.blockchain.submitted !== 'number' ||
    typeof data.blockchain.failed !== 'number' ||
    typeof data.blockchain.notSubmitted !== 'number'
  ) {
    throw new Error('The analytics service returned an invalid response.')
  }
  if (!Array.isArray(data.claimTrend)) throw new Error('The analytics service returned invalid claim trend data.')
  const claimTrend = data.claimTrend.map(item => {
    if (
      !isRecord(item) ||
      typeof item.bucket !== 'string' ||
      typeof item.claimed !== 'number' ||
      typeof item.requested !== 'number' ||
      typeof item.rejected !== 'number'
    ) {
      throw new Error('The analytics service returned invalid claim trend data.')
    }
    return { bucket: item.bucket, claimed: item.claimed, requested: item.requested, rejected: item.rejected }
  })
  const typeBreakdown = parseAnalyticsTypeBreakdown(data.typeBreakdown)
  const statusBreakdown = parseAnalyticsStatusBreakdown(data.statusBreakdown)
  return {
    window: {
      days: data.window.days,
      unit: data.window.unit,
      from: data.window.from,
      to: data.window.to,
    },
    issuanceTrend: parseAnalyticsTrend(data.issuanceTrend),
    revocationTrend: parseAnalyticsTrend(data.revocationTrend),
    claimTrend,
    typeBreakdown,
    statusBreakdown,
    blockchain: {
      confirmed: data.blockchain.confirmed,
      submitted: data.blockchain.submitted,
      failed: data.blockchain.failed,
      notSubmitted: data.blockchain.notSubmitted,
    },
  }
}

export async function getIssuerAuditLogs(token: string, limit = 100): Promise<CertificateAuditRecord[]> {
  const data = dataOf(await apiRequest(`/issuer/audit-logs?limit=${limit}`, token))
  if (!Array.isArray(data.logs)) throw new Error('The issuer service returned an invalid audit log list.')
  return data.logs.map((value: unknown): CertificateAuditRecord => {
    if (
      !isRecord(value) ||
      typeof value.id !== 'number' ||
      !Number.isSafeInteger(value.id) ||
      typeof value.certificateId !== 'string' ||
      typeof value.action !== 'string' ||
      typeof value.createdAt !== 'string'
    ) {
      throw new Error('The issuer service returned an invalid audit record.')
    }
    return {
      id: value.id,
      certificateId: value.certificateId,
      action: value.action,
      metadata: isRecord(value.metadata) ? value.metadata : null,
      createdAt: value.createdAt,
    }
  })
}

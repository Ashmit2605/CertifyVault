import * as FileSystem from 'expo-file-system/legacy'
import { apiRequest } from '@/lib/auth/api'
import { apiBaseUrl } from '@/lib/auth/config'

export type VerificationMode = 'ocr_document' | 'reference_lookup' | 'qr_signed'
export type VerificationUiStatus = 'verified' | 'review' | 'failed'
export type VerificationRecipient = 'none' | 'holder' | 'issuer' | 'both'
export type IssuerAlertStatus = 'open' | 'reviewed' | 'resolved'

export interface VerificationReportSummary {
  id: number
  reportRef: string
  certificateId: string | null
  verificationMode: VerificationMode
  status: string
  uiStatus: VerificationUiStatus
  overallOutcome: string
  authenticityScore: number | null
  riskScore: number | null
  studentName: string | null
  certificateTitle: string | null
  institutionName: string | null
  verifierNote: string | null
  sentTo: VerificationRecipient
  sentToHolderAt: string | null
  sentToIssuerAt: string | null
  issuerStatus: IssuerAlertStatus
  isSaved: boolean
  createdAt: string
  verifierName: string | null
  verifierEmail: string | null
}

export interface VerificationReportDetail extends VerificationReportSummary {
  verifierName: string
  verifierEmail: string
  reportJson: Record<string, unknown>
}

export interface ReferenceVerificationReport {
  found: boolean
  valid: boolean
  status: string
  certificateId: string
  qrTokenValid: boolean | null
  qrTokenError: string | null
  certificate: {
    certificateId: string
    certificateNumber: string | null
    certificateType: string
    title: string
    studentName: string
    course: string
    grade: string | null
    issueDate: string | null
    lifecycleStatus: string
    institutionName: string | null
    issuerActive: boolean | null
    blockchainNetwork: string | null
    blockchainTxHash: string | null
  } | null
  cryptographicChecks: {
    vcSignature: { status: string; detail: string }
    blockchain: { status: string; network: string | null; txHash: string | null }
  } | null
  warnings: string[]
}

export interface DocumentVerificationReport {
  status: 'VERIFIED_MATCH' | 'MISMATCH' | 'MANUAL_REVIEW' | 'ORIGINAL_NOT_FOUND' | 'ORIGINAL_FILE_UNAVAILABLE' | 'PROCESSING_FAILED'
  reasons: string[]
  disclaimer: string
  matchedBy: string[]
  uploadedDocument: Record<string, unknown> | null
  originalRecord: {
    certificateId: string
    certificateNumber: string | null
    certificateType: string
    institutionName: string | null
    issueDate: string | null
    lifecycleStatus: string
  } | null
  cryptographicVerification: Record<string, unknown> | null
  forensicAnalysis: Record<string, unknown> | null
  qrAnalysis: Record<string, unknown> | null
  pdfHashComparison: Record<string, unknown> | null
  comparison: Record<string, unknown> | null
  authenticityAssessment: {
    authenticityScore: number
    riskScore: number
    verdict: string
    overallOutcome?: string
    summary: string
    factors: Array<Record<string, unknown>>
    disclaimer: string
  } | null
  ambiguousMatches?: { count: number; candidates: Record<string, unknown>[] }
}

export interface VerifierDashboard {
  stats: { total: number; verified: number; review: number; failed: number }
  activity: { day: string; count: number }[]
  recent: VerificationReportSummary[]
}

const modes: readonly VerificationMode[] = ['ocr_document', 'reference_lookup', 'qr_signed']
const uiStatuses: readonly VerificationUiStatus[] = ['verified', 'review', 'failed']
const recipients: readonly VerificationRecipient[] = ['none', 'holder', 'issuer', 'both']
const issuerStatuses: readonly IssuerAlertStatus[] = ['open', 'reviewed', 'resolved']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nullableString(value: unknown): value is string | null {
  return typeof value === 'string' || value === null
}

function nullableScore(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

function isOneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === 'string' && values.includes(value as T)
}

function classifyUiStatus(overallOutcome: string, status: string): VerificationUiStatus {
  const outcome = overallOutcome.toUpperCase()
  const normalizedStatus = status.toLowerCase()
  if (outcome === 'VERIFIED_AUTHENTIC' || normalizedStatus === 'issued' || normalizedStatus === 'verified_match') {
    return 'verified'
  }
  if (
    outcome === 'VERIFIED_TAMPERED' ||
    ['mismatch', 'revoked', 'integrity_mismatch', 'qr_invalid', 'expired', 'processing_failed'].includes(normalizedStatus)
  ) {
    return 'failed'
  }
  return 'review'
}

function parseSummary(value: unknown): VerificationReportSummary {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.reportRef !== 'string' ||
    !nullableString(value.certificateId) ||
    !isOneOf(value.verificationMode, modes) ||
    typeof value.status !== 'string' ||
    typeof value.overallOutcome !== 'string' ||
    (value.uiStatus !== undefined && !isOneOf(value.uiStatus, uiStatuses)) ||
    !nullableScore(value.authenticityScore) ||
    !nullableScore(value.riskScore) ||
    !nullableString(value.studentName) ||
    !nullableString(value.certificateTitle) ||
    !nullableString(value.institutionName) ||
    !nullableString(value.verifierNote) ||
    !isOneOf(value.sentTo, recipients) ||
    !nullableString(value.sentToHolderAt) ||
    !nullableString(value.sentToIssuerAt) ||
    !isOneOf(value.issuerStatus, issuerStatuses) ||
    typeof value.isSaved !== 'boolean' ||
    typeof value.createdAt !== 'string' ||
    (value.verifierName !== undefined && typeof value.verifierName !== 'string') ||
    (value.verifierEmail !== undefined && typeof value.verifierEmail !== 'string')
  ) {
    throw new Error('The verification service returned an invalid report.')
  }
  return {
    id: value.id,
    reportRef: value.reportRef,
    certificateId: value.certificateId,
    verificationMode: value.verificationMode,
    status: value.status,
    uiStatus: isOneOf(value.uiStatus, uiStatuses) ? value.uiStatus : classifyUiStatus(value.overallOutcome, value.status),
    overallOutcome: value.overallOutcome,
    authenticityScore: value.authenticityScore,
    riskScore: value.riskScore,
    studentName: value.studentName,
    certificateTitle: value.certificateTitle,
    institutionName: value.institutionName,
    verifierNote: value.verifierNote,
    sentTo: value.sentTo,
    sentToHolderAt: value.sentToHolderAt,
    sentToIssuerAt: value.sentToIssuerAt,
    issuerStatus: value.issuerStatus,
    isSaved: value.isSaved,
    createdAt: value.createdAt,
    verifierName: typeof value.verifierName === 'string' ? value.verifierName : null,
    verifierEmail: typeof value.verifierEmail === 'string' ? value.verifierEmail : null,
  }
}

function getData(response: unknown) {
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The verification service returned an invalid response.')
  }
  return response.data
}

export async function getHolderVerificationReports(token: string): Promise<VerificationReportSummary[]> {
  const data = getData(await apiRequest('/holder/verification-reports', token))
  if (!Array.isArray(data.reports)) {
    throw new Error('The verification service returned an invalid report list.')
  }
  return data.reports.map(parseSummary)
}

export async function getVerificationReportDetail(
  token: string,
  reportId: number,
): Promise<VerificationReportDetail> {
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    throw new Error('The verification report ID is invalid.')
  }
  const data = getData(await apiRequest(`/verification/reports/${reportId}`, token))
  if (!isRecord(data.report) || !isRecord(data.report.reportJson)) {
    throw new Error('The verification service returned invalid report details.')
  }
  const report = parseSummary(data.report)
  if (typeof data.report.verifierName !== 'string' || typeof data.report.verifierEmail !== 'string') {
    throw new Error('The verification service returned invalid verifier information.')
  }
  return {
    ...report,
    verifierName: data.report.verifierName,
    verifierEmail: data.report.verifierEmail,
    reportJson: data.report.reportJson,
  }
}

export async function listIssuerVerifierAlerts(token: string): Promise<VerificationReportSummary[]> {
  const data = getData(await apiRequest('/issuer/verifier-alerts', token))
  if (!Array.isArray(data.alerts)) {
    throw new Error('The verification service returned an invalid issuer alert list.')
  }
  return data.alerts.map(parseSummary)
}

export async function updateIssuerVerifierAlertStatus(
  token: string,
  reportId: number,
  issuerStatus: IssuerAlertStatus,
): Promise<VerificationReportSummary> {
  if (!Number.isSafeInteger(reportId) || reportId < 1 || !issuerStatuses.includes(issuerStatus)) {
    throw new Error('The verifier alert update is invalid.')
  }
  const data = getData(await apiRequest(`/issuer/verifier-alerts/${reportId}/status`, token, {
    method: 'PATCH',
    body: JSON.stringify({ issuerStatus }),
  }))
  if (!isRecord(data.report)) throw new Error('The verification service returned an invalid alert update.')
  return parseSummary(data.report)
}

export async function verifyByReference(token: string, reference: string): Promise<ReferenceVerificationReport> {
  const response = await apiRequest('/verification/reference', token, {
    method: 'POST',
    body: JSON.stringify({ reference }),
  })
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The verification service returned an invalid response.')
  }
  return response.data as unknown as ReferenceVerificationReport
}

export async function verifyDocument(
  token: string,
  file: { uri: string; name: string; mimeType?: string },
  hints: { certificateId?: string; certificateNumber?: string; prn?: string } = {},
): Promise<DocumentVerificationReport> {
  const form = new FormData()
  // Resolve the picker URI through native fetch. Using expo-file-system's
  // File.bytes() here can fail on Android with a missing READ permission for
  // content:// URIs. The fetched Blob is accepted by native FormData and keeps
  // the document provider's temporary read grant.
  const documentResponse = await fetch(file.uri)
  if (!documentResponse.ok) {
    throw new Error('The selected document could not be read.')
  }
  // Keep the bytes returned by native fetch, but normalize the multipart
  // content type. Android local-URI responses can report text/plain or an
  // empty type even when the selected file is a PDF/image, which Multer
  // correctly rejects before the backend can inspect the file signature.
  const extension = file.name.toLowerCase().split('.').pop()
  const fallbackMimeType =
    extension === 'pdf'
      ? 'application/pdf'
      : extension === 'png'
        ? 'image/png'
        : extension === 'jpg' || extension === 'jpeg'
          ? 'image/jpeg'
          : 'application/octet-stream'
  const mimeType =
    file.mimeType === 'application/pdf' ||
    file.mimeType === 'image/png' ||
    file.mimeType === 'image/jpeg' ||
    file.mimeType === 'image/jpg'
      ? file.mimeType
      : fallbackMimeType
  const fetchedBlob = await documentResponse.blob()
  const documentBlob = new Blob([fetchedBlob], { type: mimeType })
  form.append('file', documentBlob, file.name)
  form.append('includeDiffMap', 'false')
  if (hints.certificateId) form.append('certificateId', hints.certificateId)
  if (hints.certificateNumber) form.append('certificateNumber', hints.certificateNumber)
  if (hints.prn) form.append('prn', hints.prn)
  const response = await apiRequest('/verification/document', token, { method: 'POST', body: form })
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The verification service returned an invalid report.')
  }
  return response.data as unknown as DocumentVerificationReport
}

export async function getVerifierDashboard(token: string): Promise<VerifierDashboard> {
  const response = await apiRequest('/verification/reports/dashboard', token)
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The verification service returned an invalid dashboard.')
  }
  const data = response.data
  if (!isRecord(data.stats) || !Array.isArray(data.activity) || !Array.isArray(data.recent)) {
    throw new Error('The verification service returned an invalid dashboard.')
  }
  return {
    stats: data.stats as VerifierDashboard['stats'],
    activity: data.activity as VerifierDashboard['activity'],
    recent: data.recent.map(parseSummary),
  }
}

export async function listVerifierReports(
  token: string,
  options: { search?: string; status?: string; savedOnly?: boolean; page?: number; pageSize?: number } = {},
): Promise<{ reports: VerificationReportSummary[]; pagination: { page: number; pageSize: number; total: number } }> {
  const params = new URLSearchParams()
  if (options.search) params.set('search', options.search)
  if (options.status && options.status !== 'all') params.set('status', options.status)
  if (options.savedOnly) params.set('savedOnly', 'true')
  if (options.page) params.set('page', String(options.page))
  if (options.pageSize) params.set('pageSize', String(options.pageSize))
  const response = await apiRequest(`/verification/reports${params.size ? `?${params.toString()}` : ''}`, token)
  const data = getData(response)
  if (!Array.isArray(data.reports) || !isRecord(data.pagination)) {
    throw new Error('The verification service returned an invalid report list.')
  }
  return {
    reports: data.reports.map(parseSummary),
    pagination: data.pagination as unknown as { page: number; pageSize: number; total: number },
  }
}

export async function toggleVerifierReportSaved(
  token: string,
  reportId: number,
  isSaved: boolean,
): Promise<VerificationReportSummary> {
  const response = await apiRequest(`/verification/reports/${reportId}/save`, token, {
    method: 'PATCH',
    body: JSON.stringify({ isSaved }),
  })
  const data = getData(response)
  if (!isRecord(data.report)) throw new Error('The verification service returned an invalid report.')
  return parseSummary(data.report)
}

export async function saveVerifierReport(
  token: string,
  payload: {
    verificationMode: VerificationMode
    certificateId?: string | null
    status: string
    overallOutcome: string
    authenticityScore?: number | null
    riskScore?: number | null
    studentName?: string | null
    certificateTitle?: string | null
    institutionName?: string | null
    verifierNote?: string | null
    reportJson: Record<string, unknown>
    sendTo: VerificationRecipient
    isSaved?: boolean
  },
): Promise<{ report: VerificationReportSummary; delivery: { issuerLinked: boolean; holderLinked: boolean } }> {
  const response = await apiRequest('/verification/reports', token, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  const data = getData(response)
  if (!isRecord(data.report) || !isRecord(data.delivery)) {
    throw new Error('The verification service returned an invalid saved report.')
  }
  return {
    report: parseSummary(data.report),
    delivery: data.delivery as unknown as { issuerLinked: boolean; holderLinked: boolean },
  }
}

export const BULK_RESULTS = ['VERIFIED', 'INVALID', 'INCONCLUSIVE', 'MANUAL_REVIEW', 'NOT_FOUND', 'REVOKED', 'EXPIRED'] as const
export type BulkResult = (typeof BULK_RESULTS)[number]

const BULK_STATUSES = ['queued', 'processing', 'completed', 'completed_with_errors', 'failed'] as const
export type BulkJobStatus = (typeof BULK_STATUSES)[number]

export interface BulkVerificationJob {
  id: number
  status: BulkJobStatus
  originalFilename: string
  totalCount: number
  createdAt: string
  failureMessage: string | null
}

export interface BulkVerificationDetail {
  job: BulkVerificationJob
  /** Counted from the pages: the job's own counters are only written when the batch ends. */
  processed: number
  counts: Record<BulkResult, number>
}

function parseBulkJob(value: unknown): BulkVerificationJob {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !BULK_STATUSES.includes(value.status as BulkJobStatus) ||
    typeof value.originalFilename !== 'string' ||
    typeof value.totalCount !== 'number' ||
    typeof value.createdAt !== 'string'
  ) {
    throw new Error('The bulk verification service returned an invalid job.')
  }
  return {
    id: value.id,
    status: value.status as BulkJobStatus,
    originalFilename: value.originalFilename,
    totalCount: value.totalCount,
    createdAt: value.createdAt,
    failureMessage: typeof value.failureMessage === 'string' ? value.failureMessage : null,
  }
}

function parseBulkDetail(response: unknown): BulkVerificationDetail {
  const data = getData(response)
  if (!Array.isArray(data.items)) throw new Error('The bulk verification service returned invalid results.')
  const counts = Object.fromEntries(BULK_RESULTS.map(result => [result, 0])) as Record<BulkResult, number>
  let processed = 0
  for (const item of data.items) {
    if (!isRecord(item)) continue
    if (item.status === 'completed' || item.status === 'failed') processed += 1
    if (BULK_RESULTS.includes(item.finalStatus as BulkResult)) counts[item.finalStatus as BulkResult] += 1
  }
  return { job: parseBulkJob(data.job), processed, counts }
}

/** POST /verification/bulk */
export async function createBulkVerification(
  token: string,
  file: { uri: string; name: string; mimeType?: string },
): Promise<BulkVerificationDetail> {
  const form = new FormData()
  form.append('file', { uri: file.uri, name: file.name, type: file.mimeType ?? 'application/pdf' } as unknown as Blob)
  return parseBulkDetail(await apiRequest('/verification/bulk', token, { method: 'POST', body: form }))
}

/** GET /verification/bulk (newest first) */
export async function listBulkVerifications(token: string): Promise<BulkVerificationJob[]> {
  const { jobs } = getData(await apiRequest('/verification/bulk', token))
  if (!Array.isArray(jobs)) throw new Error('The bulk verification service returned an invalid history.')
  return jobs.map(parseBulkJob)
}

/** GET /verification/bulk/:jobId */
export async function getBulkVerification(token: string, jobId: number): Promise<BulkVerificationDetail> {
  return parseBulkDetail(await apiRequest(`/verification/bulk/${jobId}`, token))
}

/** GET /verification/bulk/:jobId/report.{pdf,csv}. Saves the server's report to the cache and returns its URI. */
export async function downloadBulkReport(token: string, jobId: number, format: 'pdf' | 'csv'): Promise<string> {
  if (!FileSystem.cacheDirectory) throw new Error('File storage is unavailable on this device.')
  // Same naming as the backend's bulkReportFilename().
  const kind = format === 'pdf' ? 'Report' : 'Data'
  const date = new Date().toISOString().slice(0, 10)
  const fileUri = `${FileSystem.cacheDirectory}CertifyVault_Bulk_Verification_${kind}_Job_${jobId}_${date}.${format}`

  let status: number
  try {
    const result = await FileSystem.downloadAsync(`${apiBaseUrl}/verification/bulk/${jobId}/report.${format}`, fileUri, {
      headers: { Authorization: `Bearer ${token}` },
    })
    status = result.status
  } catch {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw new Error('The report could not be downloaded. Check your connection and try again.')
  }
  if (status !== 200) {
    // On an error the saved file holds the server's JSON message, not a report.
    const body: unknown = await FileSystem.readAsStringAsync(fileUri).then(JSON.parse).catch(() => null)
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw new Error(isRecord(body) && typeof body.message === 'string' ? body.message : 'The report could not be downloaded.')
  }
  return fileUri
}

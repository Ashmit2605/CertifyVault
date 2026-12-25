import { apiRequest } from '@/lib/auth/api'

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

function parseSummary(value: unknown): VerificationReportSummary {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.reportRef !== 'string' ||
    !nullableString(value.certificateId) ||
    !isOneOf(value.verificationMode, modes) ||
    typeof value.status !== 'string' ||
    !isOneOf(value.uiStatus, uiStatuses) ||
    typeof value.overallOutcome !== 'string' ||
    !nullableScore(value.authenticityScore) ||
    !nullableScore(value.riskScore) ||
    !nullableString(value.studentName) ||
    !nullableString(value.certificateTitle) ||
    !nullableString(value.institutionName) ||
    !nullableString(value.verifierNote) ||
    !isOneOf(value.sentTo, recipients) ||
    !nullableString(value.sentToHolderAt) ||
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
    uiStatus: value.uiStatus,
    overallOutcome: value.overallOutcome,
    authenticityScore: value.authenticityScore,
    riskScore: value.riskScore,
    studentName: value.studentName,
    certificateTitle: value.certificateTitle,
    institutionName: value.institutionName,
    verifierNote: value.verifierNote,
    sentTo: value.sentTo,
    sentToHolderAt: value.sentToHolderAt,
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

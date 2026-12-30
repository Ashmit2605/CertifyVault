import { apiRequest } from '@/lib/auth/api'
import * as FileSystem from 'expo-file-system/legacy'
import { apiBaseUrl } from '@/lib/auth/config'
import { downloadAuthenticatedFile } from '@/lib/api/authenticatedFile'

export const CLAIM_PROOF_TYPE_LABELS: Record<string, string> = {
  student_id: 'College / Student ID card',
  government_id: 'Government photo ID',
  physical_marksheet: 'Physical marksheet / certificate copy',
  admission_receipt: 'Admission / fee receipt',
  bonafide_letter: 'Bonafide / institution letter',
  other: 'Other supporting document',
}

export interface IssuerClaimEvidenceFile {
  id: number
  proofType: string
  fileName: string
  mimeType: string
  size: number
  note: string | null
  createdAt: string
}

export interface IssuerClaimRequest {
  id: number
  certificateId: string
  studentName: string
  title: string
  course: string | null
  issueDate: string | null
  status: string
  claimMethod: string
  evidenceCategory: string | null
  decisionReason: string | null
  reviewedAt: string | null
  createdAt: string
  requesterName: string | null
  requesterEmail: string | null
  recordEmail: string | null
  evidenceFiles: IssuerClaimEvidenceFile[]
}

const claimProofExtensions: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

export interface IssuerRecipient {
  id: number
  recipientName: string
  institutionReference: string | null
  email: string | null
  emailVerifiedAt: string | null
  createdAt: string
}

export type InvitationLifecycleStatus =
  | 'not_invited'
  | 'pending'
  | 'invitation_sent'
  | 'claimed'
  | 'expired'
  | 'failed'
  | 'revoked'

export type InvitationDeliveryStatus = 'queued' | 'sending' | 'sent' | 'retry' | 'failed'

export interface InvitationDeliverySummary {
  id: number
  status: InvitationDeliveryStatus
  attempts: number
  queuedAt: string
  latestAttemptAt: string
  nextAttemptAt: string
}

export interface InvitationHistoryEntry {
  id: number
  outboxId: number | null
  action: 'queued' | 'resent' | 'sent' | 'revoked' | 'claimed'
  at: string
  deliveryStatus: InvitationDeliveryStatus | null
  attempts: number | null
}

export interface ClaimInvitationSummary {
  status: InvitationLifecycleStatus
  resendCount: number
  firstInvitationAt: string | null
  lastSentAt: string | null
  expiresAt: string | null
  latestDelivery: InvitationDeliverySummary | null
}

export interface ClaimInvitationDetails extends ClaimInvitationSummary {
  claimStatus: string | null
  claimMethod: string | null
  claimedAt: string | null
  deliveryStatus: InvitationDeliveryStatus | null
  history: InvitationHistoryEntry[]
}

export interface BulkInvitationCounts {
  eligible: number
  notInvited: number
  invited: number
  pending: number
  claimed: number
  expired: number
  failed: number
  revoked: number
  notEligibleWithoutEmail: number
  notIssued: number
}

export interface PendingInvitationDeliveryCounts {
  queued: number
  sending: number
  retry: number
}

export interface IssuerCertificateRecipient {
  id: number
  certificateId: string
  certificateNumber: string | null
  studentName: string
  title: string
  course: string
  status: string
  issuedAt: string | null
  recipientId: number | null
  recipientName: string | null
  email: string | null
  emailVerifiedAt: string | null
  institutionReference: string | null
  invitation: ClaimInvitationSummary
}

export interface IssuerBulkCertificate extends IssuerCertificateRecipient {
  jobId: number
  jobCreatedAt: string
  jobStatus: string
}

export interface BulkAttestationResult {
  attestedRecipients: number
  queuedInvitations: number
  alreadyClaimed: number
  invitationAlreadyHandled: number
  alreadyPending: number
  alreadyInvited: number
  alreadyRevoked: number
  skippedWithoutEmail: number
  skippedNotIssued: number
  invitationCounts: BulkInvitationCounts
  pendingByDeliveryStatus: PendingInvitationDeliveryCounts
}

export interface QueueInvitationResult {
  claimId: number
  outcome: 'queued' | 'already_pending'
  deliveryStatus: InvitationDeliveryStatus
  invitationStatus: 'pending'
  resendCount: number
}

export interface RecipientCertificate {
  id: number
  certificateId: string
  certificateNumber: string | null
  title: string
  certificateType: string
  course: string
  issueDate: string | null
  status: string
  issuedAt: string | null
}

const invitationStatuses: InvitationLifecycleStatus[] = [
  'not_invited', 'pending', 'invitation_sent', 'claimed', 'expired', 'failed', 'revoked',
]
const deliveryStatuses: InvitationDeliveryStatus[] = ['queued', 'sending', 'sent', 'retry', 'failed']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function dataOf(response: unknown): Record<string, unknown> {
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The issuer service returned an invalid response.')
  }
  return response.data
}

function nullableString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new Error('The issuer service returned invalid recipient data.')
  }
  return typeof value === 'string' ? value : null
}

function numericProperties(value: unknown, keys: readonly string[]): value is Record<string, number> {
  return isRecord(value) && keys.every(key => typeof value[key] === 'number')
}

function parseInvitationSummary(value: unknown): ClaimInvitationSummary {
  if (
    !isRecord(value) ||
    typeof value.status !== 'string' ||
    !invitationStatuses.includes(value.status as InvitationLifecycleStatus) ||
    typeof value.resendCount !== 'number' ||
    !('firstInvitationAt' in value) ||
    !('lastSentAt' in value) ||
    !('expiresAt' in value) ||
    !('latestDelivery' in value)
  ) {
    throw new Error('The issuer service returned invalid invitation details.')
  }
  const nullable = (key: string) => {
    const item = value[key]
    if (item !== null && typeof item !== 'string') {
      throw new Error('The issuer service returned invalid invitation details.')
    }
    return item
  }
  let latestDelivery: InvitationDeliverySummary | null = null
  if (value.latestDelivery !== null) {
    const item = value.latestDelivery
    if (
      !isRecord(item) ||
      typeof item.id !== 'number' ||
      typeof item.status !== 'string' ||
      !deliveryStatuses.includes(item.status as InvitationDeliveryStatus) ||
      typeof item.attempts !== 'number' ||
      typeof item.queuedAt !== 'string' ||
      typeof item.latestAttemptAt !== 'string' ||
      typeof item.nextAttemptAt !== 'string'
    ) {
      throw new Error('The issuer service returned invalid invitation delivery details.')
    }
    latestDelivery = {
      id: item.id,
      status: item.status as InvitationDeliveryStatus,
      attempts: item.attempts,
      queuedAt: item.queuedAt,
      latestAttemptAt: item.latestAttemptAt,
      nextAttemptAt: item.nextAttemptAt,
    }
  }
  return {
    status: value.status as InvitationLifecycleStatus,
    resendCount: value.resendCount,
    firstInvitationAt: nullable('firstInvitationAt'),
    lastSentAt: nullable('lastSentAt'),
    expiresAt: nullable('expiresAt'),
    latestDelivery,
  }
}

function parseInvitationHistory(value: unknown): InvitationHistoryEntry {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    (typeof value.outboxId !== 'number' && value.outboxId !== null) ||
    typeof value.action !== 'string' ||
    !['queued', 'resent', 'sent', 'revoked', 'claimed'].includes(value.action) ||
    typeof value.at !== 'string' ||
    (typeof value.deliveryStatus !== 'string' && value.deliveryStatus !== null) ||
    (typeof value.deliveryStatus === 'string' && !deliveryStatuses.includes(value.deliveryStatus as InvitationDeliveryStatus)) ||
    (typeof value.attempts !== 'number' && value.attempts !== null)
  ) {
    throw new Error('The issuer service returned invalid invitation history.')
  }
  return {
    id: value.id,
    outboxId: value.outboxId,
    action: value.action as InvitationHistoryEntry['action'],
    at: value.at,
    deliveryStatus: value.deliveryStatus as InvitationDeliveryStatus | null,
    attempts: value.attempts,
  }
}

function parseInvitationCounts(value: unknown): BulkInvitationCounts {
  const keys = [
    'eligible', 'notInvited', 'invited', 'pending', 'claimed', 'expired', 'failed', 'revoked',
    'notEligibleWithoutEmail', 'notIssued',
  ]
  if (!numericProperties(value, keys)) throw new Error('The issuer service returned invalid invitation counts.')
  return {
    eligible: value.eligible,
    notInvited: value.notInvited,
    invited: value.invited,
    pending: value.pending,
    claimed: value.claimed,
    expired: value.expired,
    failed: value.failed,
    revoked: value.revoked,
    notEligibleWithoutEmail: value.notEligibleWithoutEmail,
    notIssued: value.notIssued,
  }
}

function parseIssuerCertificateRecipient(value: unknown): IssuerCertificateRecipient {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.certificateId !== 'string' ||
    typeof value.studentName !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.course !== 'string' ||
    typeof value.status !== 'string' ||
    (typeof value.recipientId !== 'number' && value.recipientId !== null) ||
    (typeof value.recipientName !== 'string' && value.recipientName !== null) ||
    (typeof value.email !== 'string' && value.email !== null) ||
    (typeof value.emailVerifiedAt !== 'string' && value.emailVerifiedAt !== null) ||
    (typeof value.institutionReference !== 'string' && value.institutionReference !== null) ||
    !('invitation' in value)
  ) {
    throw new Error('The issuer service returned an invalid certificate recipient.')
  }
  return {
    id: value.id,
    certificateId: value.certificateId,
    certificateNumber: nullableString(value, 'certificateNumber'),
    studentName: value.studentName,
    title: value.title,
    course: value.course,
    status: value.status,
    issuedAt: nullableString(value, 'issuedAt'),
    recipientId: value.recipientId,
    recipientName: value.recipientName,
    email: value.email,
    emailVerifiedAt: value.emailVerifiedAt,
    institutionReference: value.institutionReference,
    invitation: parseInvitationSummary(value.invitation),
  }
}

export async function listIssuerRecipients(token: string, search?: string): Promise<IssuerRecipient[]> {
  const path = search?.trim()
    ? `/issuer/recipients?search=${encodeURIComponent(search.trim())}`
    : '/issuer/recipients'
  const data = dataOf(await apiRequest(path, token))
  if (!Array.isArray(data.recipients)) throw new Error('The issuer service returned an invalid recipient list.')
  return data.recipients.map((value: unknown) => {
    if (
      !isRecord(value) ||
      typeof value.id !== 'number' ||
      typeof value.recipientName !== 'string' ||
      !('institutionReference' in value) ||
      !('email' in value) ||
      !('emailVerifiedAt' in value) ||
      typeof value.createdAt !== 'string'
    ) {
      throw new Error('The issuer service returned an invalid recipient record.')
    }
    return {
      id: value.id,
      recipientName: value.recipientName,
      institutionReference: nullableString(value, 'institutionReference'),
      email: nullableString(value, 'email'),
      emailVerifiedAt: nullableString(value, 'emailVerifiedAt'),
      createdAt: value.createdAt,
    }
  })
}

export async function createIssuerRecipientRecord(
  token: string,
  input: { recipientName: string; email: string | null; institutionReference: string | null },
): Promise<void> {
  await apiRequest('/issuer/recipients', token, { method: 'POST', body: JSON.stringify(input) })
}

export async function verifyIssuerRecipientRecord(
  token: string,
  recipientId: number,
  evidence: string,
): Promise<void> {
  await apiRequest(`/issuer/recipients/${recipientId}/verify-contact`, token, {
    method: 'POST',
    body: JSON.stringify({ confirmation: true, evidence }),
  })
}

export async function listRecipientCertificates(
  token: string,
  recipientId: number,
): Promise<RecipientCertificate[]> {
  const data = dataOf(await apiRequest(`/issuer/recipients/${recipientId}/certificates`, token))
  if (!Array.isArray(data.certificates)) throw new Error('The issuer service returned an invalid certificate list.')
  return data.certificates.map((value: unknown) => {
    if (
      !isRecord(value) ||
      typeof value.id !== 'number' ||
      typeof value.certificateId !== 'string' ||
      typeof value.title !== 'string' ||
      typeof value.certificateType !== 'string' ||
      typeof value.course !== 'string' ||
      typeof value.status !== 'string'
    ) {
      throw new Error('The issuer service returned an invalid certificate record.')
    }
    return {
      id: value.id,
      certificateId: value.certificateId,
      certificateNumber: nullableString(value, 'certificateNumber'),
      title: value.title,
      certificateType: value.certificateType,
      course: value.course,
      issueDate: nullableString(value, 'issueDate'),
      status: value.status,
      issuedAt: nullableString(value, 'issuedAt'),
    }
  })
}

export async function listIssuerRecipientCertificateGroups(
  token: string,
): Promise<{ individualCertificates: IssuerCertificateRecipient[]; bulkCertificates: IssuerBulkCertificate[] }> {
  const data = dataOf(await apiRequest('/issuer/recipient-certificates', token))
  if (!Array.isArray(data.individualCertificates) || !Array.isArray(data.bulkCertificates)) {
    throw new Error('The issuer service returned invalid certificate groups.')
  }
  const bulkCertificates = data.bulkCertificates.map((value: unknown): IssuerBulkCertificate => {
    const certificate = parseIssuerCertificateRecipient(value)
    if (
      !isRecord(value) ||
      typeof value.jobId !== 'number' ||
      typeof value.jobCreatedAt !== 'string' ||
      typeof value.jobStatus !== 'string'
    ) {
      throw new Error('The issuer service returned an invalid bulk import group.')
    }
    return { ...certificate, jobId: value.jobId, jobCreatedAt: value.jobCreatedAt, jobStatus: value.jobStatus }
  })
  return {
    individualCertificates: data.individualCertificates.map(parseIssuerCertificateRecipient),
    bulkCertificates,
  }
}

export async function attestAndInviteBulkImport(
  token: string,
  jobId: number,
  evidence: string,
): Promise<BulkAttestationResult> {
  const data = dataOf(await apiRequest(`/issuer/import-jobs/${jobId}/attest-and-invite`, token, {
    method: 'POST',
    body: JSON.stringify({ confirmation: true, evidence }),
  }))
  const numericKeys = [
    'attestedRecipients', 'queuedInvitations', 'alreadyClaimed', 'invitationAlreadyHandled',
    'alreadyPending', 'alreadyInvited', 'alreadyRevoked', 'skippedWithoutEmail', 'skippedNotIssued',
  ]
  if (
    !numericProperties(data, numericKeys) ||
    !numericProperties(data.pendingByDeliveryStatus, ['queued', 'sending', 'retry'])
  ) {
    throw new Error('The issuer service returned invalid bulk attestation results.')
  }
  return {
    attestedRecipients: data.attestedRecipients,
    queuedInvitations: data.queuedInvitations,
    alreadyClaimed: data.alreadyClaimed,
    invitationAlreadyHandled: data.invitationAlreadyHandled,
    alreadyPending: data.alreadyPending,
    alreadyInvited: data.alreadyInvited,
    alreadyRevoked: data.alreadyRevoked,
    skippedWithoutEmail: data.skippedWithoutEmail,
    skippedNotIssued: data.skippedNotIssued,
    invitationCounts: parseInvitationCounts(data.invitationCounts),
    pendingByDeliveryStatus: {
      queued: data.pendingByDeliveryStatus.queued,
      sending: data.pendingByDeliveryStatus.sending,
      retry: data.pendingByDeliveryStatus.retry,
    },
  }
}

export async function getIssuerClaimInvitationStatus(
  token: string,
  certificateId: string,
): Promise<ClaimInvitationDetails> {
  const data = dataOf(await apiRequest(
    `/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`,
    token,
  ))
  if (!isRecord(data.status)) throw new Error('The issuer service returned invalid invitation status.')
  const details = data.status
  if (
    typeof details.invitationStatus !== 'string' ||
    !invitationStatuses.includes(details.invitationStatus as InvitationLifecycleStatus) ||
    (typeof details.claimStatus !== 'string' && details.claimStatus !== null) ||
    (typeof details.claimMethod !== 'string' && details.claimMethod !== null) ||
    (typeof details.claimedAt !== 'string' && details.claimedAt !== null) ||
    (typeof details.deliveryStatus !== 'string' && details.deliveryStatus !== null) ||
    (typeof details.deliveryStatus === 'string' && !deliveryStatuses.includes(details.deliveryStatus as InvitationDeliveryStatus)) ||
    !Array.isArray(details.history)
  ) {
    throw new Error('The issuer service returned invalid invitation history.')
  }
  const summary = parseInvitationSummary({ ...details, status: details.invitationStatus })
  return {
    ...summary,
    claimStatus: details.claimStatus,
    claimMethod: details.claimMethod,
    claimedAt: details.claimedAt,
    deliveryStatus: details.deliveryStatus as InvitationDeliveryStatus | null,
    history: details.history.map(parseInvitationHistory),
  }
}

export async function queueIssuerClaimInvitation(
  token: string,
  certificateId: string,
  intent?: 'send' | 'resend',
): Promise<QueueInvitationResult> {
  const data = dataOf(await apiRequest(
    `/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`,
    token,
    {
      method: 'POST',
      ...(intent ? { body: JSON.stringify({ intent }) } : {}),
    },
  ))
  if (
    typeof data.claimId !== 'number' ||
    !['queued', 'already_pending'].includes(String(data.outcome)) ||
    typeof data.deliveryStatus !== 'string' ||
    !deliveryStatuses.includes(data.deliveryStatus as InvitationDeliveryStatus) ||
    data.invitationStatus !== 'pending' ||
    typeof data.resendCount !== 'number'
  ) {
    throw new Error('The issuer service returned invalid invitation queue details.')
  }
  return {
    claimId: data.claimId,
    outcome: data.outcome as QueueInvitationResult['outcome'],
    deliveryStatus: data.deliveryStatus as InvitationDeliveryStatus,
    invitationStatus: 'pending',
    resendCount: data.resendCount,
  }
}

export async function listIssuerClaims(token: string): Promise<IssuerClaimRequest[]> {
  const claims = dataOf(await apiRequest('/issuer/claim-requests', token)).claims
  if (!Array.isArray(claims)) throw new Error('The issuer service returned an invalid claim list.')
  return claims.map((value: unknown): IssuerClaimRequest => {
    if (
      !isRecord(value) ||
      typeof value.id !== 'number' ||
      !Number.isSafeInteger(value.id) ||
      typeof value.certificateId !== 'string' ||
      typeof value.studentName !== 'string' ||
      typeof value.title !== 'string' ||
      (typeof value.course !== 'string' && value.course !== null) ||
      (typeof value.issueDate !== 'string' && value.issueDate !== null) ||
      typeof value.status !== 'string' ||
      typeof value.claimMethod !== 'string' ||
      (typeof value.evidenceCategory !== 'string' && value.evidenceCategory !== null) ||
      (typeof value.decisionReason !== 'string' && value.decisionReason !== null) ||
      (typeof value.reviewedAt !== 'string' && value.reviewedAt !== null) ||
      typeof value.createdAt !== 'string' ||
      (typeof value.requesterName !== 'string' && value.requesterName !== null) ||
      (typeof value.requesterEmail !== 'string' && value.requesterEmail !== null) ||
      (typeof value.recordEmail !== 'string' && value.recordEmail !== null) ||
      !Array.isArray(value.evidenceFiles)
    ) {
      throw new Error('The issuer service returned an invalid claim request.')
    }
    const evidenceFiles = value.evidenceFiles.map((file: unknown): IssuerClaimEvidenceFile => {
      if (
        !isRecord(file) ||
        typeof file.id !== 'number' ||
        !Number.isSafeInteger(file.id) ||
        typeof file.proofType !== 'string' ||
        typeof file.fileName !== 'string' ||
        typeof file.mimeType !== 'string' ||
        typeof file.size !== 'number' ||
        !Number.isSafeInteger(file.size) ||
        (typeof file.note !== 'string' && file.note !== null) ||
        typeof file.createdAt !== 'string'
      ) {
        throw new Error('The issuer service returned invalid claim evidence information.')
      }
      return {
        id: file.id,
        proofType: file.proofType,
        fileName: file.fileName,
        mimeType: file.mimeType,
        size: file.size,
        note: file.note,
        createdAt: file.createdAt,
      }
    })
    return {
      id: value.id,
      certificateId: value.certificateId,
      studentName: value.studentName,
      title: value.title,
      course: value.course,
      issueDate: value.issueDate,
      status: value.status,
      claimMethod: value.claimMethod,
      evidenceCategory: value.evidenceCategory,
      decisionReason: value.decisionReason,
      reviewedAt: value.reviewedAt,
      createdAt: value.createdAt,
      requesterName: value.requesterName,
      requesterEmail: value.requesterEmail,
      recordEmail: value.recordEmail,
      evidenceFiles,
    }
  })
}

export async function downloadIssuerClaimEvidence(
  token: string,
  claimId: number,
  file: IssuerClaimEvidenceFile,
): Promise<string> {
  const extension = claimProofExtensions[file.mimeType]
  if (!extension) throw new Error('This supporting proof type cannot be opened in the app.')
  if (!FileSystem.cacheDirectory) throw new Error('Temporary file storage is unavailable on this device.')
  return downloadAuthenticatedFile(
    `${apiBaseUrl}/issuer/claim-requests/${claimId}/evidence/${file.id}`,
    token,
    `${FileSystem.cacheDirectory}claim-${claimId}-evidence-${file.id}.${extension}`,
    file.mimeType,
  )
}

export async function decideIssuerClaim(
  token: string,
  claimId: number,
  decision: 'approve' | 'reject',
  reason: string,
): Promise<void> {
  await apiRequest(`/issuer/claim-requests/${claimId}/decision`, token, {
    method: 'POST',
    body: JSON.stringify({ decision, reason }),
  })
}

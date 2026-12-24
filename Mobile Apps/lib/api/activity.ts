import { apiRequest } from '@/lib/auth/api'
import type { ClaimRequest } from '@/lib/api/claims'
import { getHolderIssues } from '@/lib/api/issues'
import { getHolderVerificationReports } from '@/lib/api/verification'
import { getHolderCredentials } from '@/lib/api/dashboard'

export type HolderActivityCategory = 'credential' | 'verification' | 'issue' | 'claim'

export interface HolderActivityEvent {
  id: string
  category: HolderActivityCategory
  title: string
  detail: string
  occurredAt: string
  certificateId: string | null
  statusLabel: string | null
}

export interface HolderActivityFeed {
  events: HolderActivityEvent[]
  sourceErrors: { source: string; message: string }[]
}

function isValidDate(value: string) {
  return !Number.isNaN(new Date(value).getTime())
}

function outcomeLabel(outcome: string) {
  return outcome.replace(/[_-]+/g, ' ').toLowerCase().replace(/\b\w/g, char => char.toUpperCase())
}

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Could not load this activity source.'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function getHolderClaimRequests(token: string): Promise<ClaimRequest[]> {
  const response = await apiRequest('/holder/claim-requests', token)
  if (!isRecord(response) || !isRecord(response.data) || !Array.isArray(response.data.claims)) {
    throw new Error('The claims service returned an invalid request list.')
  }
  return response.data.claims.map((value): ClaimRequest => {
    if (
      !isRecord(value) ||
      typeof value.claimId !== 'number' ||
      !Number.isSafeInteger(value.claimId) ||
      typeof value.certificateId !== 'string' ||
      typeof value.title !== 'string' ||
      !(typeof value.institutionName === 'string' || value.institutionName === null) ||
      typeof value.status !== 'string' ||
      typeof value.claimMethod !== 'string' ||
      typeof value.createdAt !== 'string'
    ) {
      throw new Error('The claims service returned an invalid claim request.')
    }
    return {
      claimId: value.claimId,
      certificateId: value.certificateId,
      title: value.title,
      institutionName: value.institutionName,
      status: value.status,
      claimMethod: value.claimMethod,
      createdAt: value.createdAt,
    }
  })
}

export async function getHolderActivity(token: string): Promise<HolderActivityFeed> {
  const [credentialsResult, reportsResult, issuesResult, claimsResult] = await Promise.allSettled([
    getHolderCredentials(token),
    getHolderVerificationReports(token),
    getHolderIssues(token),
    getHolderClaimRequests(token),
  ])
  const sourceErrors: HolderActivityFeed['sourceErrors'] = []

  if (credentialsResult.status === 'rejected') {
    sourceErrors.push({ source: 'Credential claims', message: errorMessage(credentialsResult.reason) })
  }
  if (reportsResult.status === 'rejected') {
    sourceErrors.push({ source: 'Verification reports', message: errorMessage(reportsResult.reason) })
  }
  if (issuesResult.status === 'rejected') {
    sourceErrors.push({ source: 'Issue submissions', message: errorMessage(issuesResult.reason) })
  }
  if (claimsResult.status === 'rejected') {
    sourceErrors.push({ source: 'Claim requests', message: errorMessage(claimsResult.reason) })
  }
  if (sourceErrors.length === 4) {
    throw new Error(sourceErrors.map(item => `${item.source}: ${item.message}`).join(' '))
  }

  const events: HolderActivityEvent[] = []
  if (credentialsResult.status === 'fulfilled') {
    for (const credential of credentialsResult.value) {
      if (!credential.claimedAt || !isValidDate(credential.claimedAt)) continue
      events.push({
        id: `credential:${credential.claimId}`,
        category: 'credential',
        title: 'Credential added to wallet',
        detail: credential.title,
        occurredAt: credential.claimedAt,
        certificateId: credential.certificateId,
        statusLabel: null,
      })
    }
  }
  if (reportsResult.status === 'fulfilled') {
    for (const report of reportsResult.value) {
      const occurredAt = report.sentToHolderAt ?? report.createdAt
      if (!isValidDate(occurredAt)) continue
      events.push({
        id: `verification:${report.id}`,
        category: 'verification',
        title: 'Verification report received',
        detail: report.certificateTitle || report.certificateId || report.reportRef,
        occurredAt,
        certificateId: report.certificateId,
        statusLabel: outcomeLabel(report.overallOutcome),
      })
    }
  }
  if (issuesResult.status === 'fulfilled') {
    for (const issue of issuesResult.value) {
      if (!isValidDate(issue.submittedAt)) continue
      events.push({
        id: `issue:${issue.id}`,
        category: 'issue',
        title: 'Issue submitted',
        detail: `${issue.referenceNo} · ${issue.credential}`,
        occurredAt: issue.submittedAt,
        certificateId: issue.certificateId,
        statusLabel: `Current status: ${outcomeLabel(issue.status)}`,
      })
    }
  }
  if (claimsResult.status === 'fulfilled') {
    for (const claim of claimsResult.value) {
      if (!isValidDate(claim.createdAt)) continue
      events.push({
        id: `claim:${claim.claimId}`,
        category: 'claim',
        title: 'Claim request submitted',
        detail: claim.title,
        occurredAt: claim.createdAt,
        certificateId: claim.certificateId,
        statusLabel: `Current status: ${outcomeLabel(claim.status)}`,
      })
    }
  }

  events.sort((left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime())
  return { events, sourceErrors }
}

import { apiRequest } from '@/lib/auth/api'

export interface ClaimInvitation {
  claimId: number
  certificateId: string
  title: string
  institutionName: string | null
  expiresAt: string
  usedAt: string | null
  revokedAt: string | null
  claimStatus: string
}

export interface ClaimRequest {
  claimId: number
  certificateId: string
  title: string
  institutionName: string | null
  status: string
  claimMethod: string
  createdAt: string
}

export interface ClaimCertificate {
  certificateId: string
  title: string
  institutionName: string | null
  issueDate: string | null
  expiryDate: string | null
}

export interface ClaimPreview {
  claimId: number
  certificateId: string
  title: string
  institutionName: string | null
}

export interface InstitutionIdentification {
  institutionReference?: string
  prn?: string
  seatNumber?: string
  dateOfBirth?: string
  motherName?: string
}

export interface InstitutionSearchCriteria extends InstitutionIdentification {
  institutionName: string
  holderFullName: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function nullableString(value: unknown): value is string | null {
  return typeof value === 'string' || value === null
}

async function getData(path: string, token: string, options?: RequestInit) {
  const response = await apiRequest(path, token, options)
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The claims service returned an invalid response.')
  }
  return response.data
}

function parseClaimPreview(value: unknown): ClaimPreview {
  if (
    !isRecord(value) ||
    typeof value.claimId !== 'number' ||
    !Number.isSafeInteger(value.claimId) ||
    typeof value.certificateId !== 'string' ||
    typeof value.title !== 'string' ||
    !nullableString(value.institutionName)
  ) {
    throw new Error('The claims service returned invalid certificate information.')
  }
  return {
    claimId: value.claimId,
    certificateId: value.certificateId,
    title: value.title,
    institutionName: value.institutionName,
  }
}

function parseCertificate(value: unknown): ClaimCertificate {
  if (
    !isRecord(value) ||
    typeof value.certificateId !== 'string' ||
    typeof value.title !== 'string' ||
    !nullableString(value.institutionName) ||
    !nullableString(value.issueDate) ||
    !nullableString(value.expiryDate)
  ) {
    throw new Error('The certificate service returned an invalid discovery item.')
  }
  return {
    certificateId: value.certificateId,
    title: value.title,
    institutionName: value.institutionName,
    issueDate: value.issueDate,
    expiryDate: value.expiryDate,
  }
}

export async function getClaimDashboard(token: string) {
  const [invitationData, claimData, institutionData] = await Promise.all([
    getData('/holder/credential-invitations', token),
    getData('/holder/claim-requests', token),
    getData('/holder/certificate-discovery/institutions', token),
  ])
  if (!Array.isArray(invitationData.invitations) || !Array.isArray(claimData.claims) || !Array.isArray(institutionData.institutions)) {
    throw new Error('The claims service returned an invalid dashboard response.')
  }

  const invitations = invitationData.invitations.map((value): ClaimInvitation => {
    if (
      !isRecord(value) ||
      typeof value.claimId !== 'number' ||
      !Number.isSafeInteger(value.claimId) ||
      typeof value.certificateId !== 'string' ||
      typeof value.title !== 'string' ||
      !nullableString(value.institutionName) ||
      typeof value.expiresAt !== 'string' ||
      !nullableString(value.usedAt) ||
      !nullableString(value.revokedAt) ||
      typeof value.claimStatus !== 'string'
    ) {
      throw new Error('The claims service returned an invalid invitation.')
    }
    return {
      claimId: value.claimId,
      certificateId: value.certificateId,
      title: value.title,
      institutionName: value.institutionName,
      expiresAt: value.expiresAt,
      usedAt: value.usedAt,
      revokedAt: value.revokedAt,
      claimStatus: value.claimStatus,
    }
  })

  const claims = claimData.claims.map((value): ClaimRequest => {
    if (
      !isRecord(value) ||
      typeof value.claimId !== 'number' ||
      !Number.isSafeInteger(value.claimId) ||
      typeof value.certificateId !== 'string' ||
      typeof value.title !== 'string' ||
      !nullableString(value.institutionName) ||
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

  const institutions = institutionData.institutions.map((value) => {
    if (typeof value !== 'string') {
      throw new Error('The institution service returned an invalid institution list.')
    }
    return value
  })
  return {
    invitations,
    claims,
    institutions,
  }
}

export async function verifyClaimCode(token: string, code: string) {
  const data = await getData('/claims/code/verify', token, {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
  return parseClaimPreview(data)
}

export async function completeClaimCode(token: string, code: string) {
  const data = await getData('/claims/code/complete', token, {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
  if (data.status !== 'claimed' || typeof data.certificateId !== 'string') {
    throw new Error('The claims service returned an invalid completion response.')
  }
  return { certificateId: data.certificateId }
}

export async function verifyInvitation(token: string, claimId: number, invitationToken: string) {
  const data = await getData('/credential-claims/verify-token', token, {
    method: 'POST',
    body: JSON.stringify({ claimId, token: invitationToken }),
  })
  return parseClaimPreview(data)
}

export async function completeInvitation(token: string, claimId: number, invitationToken: string) {
  const data = await getData('/credential-claims/complete', token, {
    method: 'POST',
    body: JSON.stringify({ claimId, token: invitationToken }),
  })
  if (!isRecord(data.claim)) {
    throw new Error('The claims service returned an invalid completion response.')
  }
}

export async function sendClaimOtp(
  token: string,
  options: { email?: string; claimId?: number; invitationToken?: string } = {},
) {
  const data = await getData('/holder/claim-email-otp/send', token, {
    method: 'POST',
    body: JSON.stringify(options),
  })
  if (typeof data.message !== 'string' || typeof data.maskedEmail !== 'string') {
    throw new Error('The email verification service returned an invalid response.')
  }
  return { message: data.message, maskedEmail: data.maskedEmail }
}

export async function verifyClaimOtp(
  token: string,
  otp: string,
  options: { email?: string; claimId?: number; invitationToken?: string } = {},
) {
  const data = await getData('/holder/claim-email-otp/verify', token, {
    method: 'POST',
    body: JSON.stringify({ ...options, otp }),
  })
  if (typeof data.message !== 'string') {
    throw new Error('The email verification service returned an invalid response.')
  }
  return data.message
}

export async function getEmailCertificates(token: string, email: string) {
  const data = await getData(`/holder/certificate-discovery?email=${encodeURIComponent(email)}`, token)
  if (!Array.isArray(data.certificates)) {
    throw new Error('The certificate service returned an invalid discovery list.')
  }
  return data.certificates.map(parseCertificate)
}

export async function claimEmailCertificate(token: string, certificateId: string, email: string) {
  const data = await getData('/holder/certificate-discovery/claim', token, {
    method: 'POST',
    body: JSON.stringify({ certificateId, email }),
  })
  if (data.certificateId !== certificateId || data.status !== 'claimed') {
    throw new Error('The certificate service returned an invalid claim response.')
  }
}

export async function searchInstitutionCertificates(token: string, criteria: InstitutionSearchCriteria) {
  const data = await getData('/holder/certificate-discovery/institution-search', token, {
    method: 'POST',
    body: JSON.stringify(criteria),
  })
  if (!Array.isArray(data.certificates)) {
    throw new Error('The certificate service returned an invalid discovery list.')
  }
  return data.certificates.map(parseCertificate)
}

function institutionBody(certificateId: string, criteria: InstitutionSearchCriteria, otp?: string) {
  return {
    certificateId,
    ...criteria,
    ...(otp === undefined ? {} : { otp }),
  }
}

export async function sendInstitutionOtp(token: string, certificateId: string, criteria: InstitutionSearchCriteria) {
  const data = await getData('/holder/certificate-discovery/institution-email-otp/send', token, {
    method: 'POST',
    body: JSON.stringify(institutionBody(certificateId, criteria)),
  })
  if (typeof data.message !== 'string' || typeof data.maskedEmail !== 'string') {
    throw new Error('The email verification service returned an invalid response.')
  }
  return { message: data.message, maskedEmail: data.maskedEmail }
}

export async function verifyInstitutionOtp(token: string, certificateId: string, criteria: InstitutionSearchCriteria, otp: string) {
  const data = await getData('/holder/certificate-discovery/institution-email-otp/verify', token, {
    method: 'POST',
    body: JSON.stringify(institutionBody(certificateId, criteria, otp)),
  })
  if (typeof data.message !== 'string') {
    throw new Error('The email verification service returned an invalid response.')
  }
  return data.message
}

export async function requestInstitutionApproval(token: string, certificateId: string, criteria: InstitutionSearchCriteria) {
  const data = await getData('/holder/certificate-discovery/institution-request', token, {
    method: 'POST',
    body: JSON.stringify(institutionBody(certificateId, criteria)),
  })
  if (typeof data.claimId !== 'number' || data.status !== 'requested') {
    throw new Error('The institution service returned an invalid approval response.')
  }
}

export async function claimInstitutionCertificate(token: string, certificateId: string, criteria: InstitutionSearchCriteria) {
  const data = await getData('/holder/certificate-discovery/institution-claim', token, {
    method: 'POST',
    body: JSON.stringify(institutionBody(certificateId, criteria)),
  })
  if (data.certificateId !== certificateId || data.status !== 'claimed') {
    throw new Error('The certificate service returned an invalid claim response.')
  }
}

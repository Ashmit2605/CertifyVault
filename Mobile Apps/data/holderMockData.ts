/**
 * Local mock data for the Holder dashboard (frontend-only phase).
 *
 * The shapes below mirror the website's types in Website/src/utils/holderApi.ts
 * and Website/src/data/*.ts, so these constants can later be swapped for real
 * API responses without changing the screens.
 *
 * Mock rules used by the screens:
 *   - Any OTP: 123456
 *   - A valid invitation claim code: MOCK_CLAIM_CODE (below)
 *   - Institution reference that matches one certificate: "PCCOER-2026-0457"
 */

// ── Website/src/data/holderMockData.ts ────────────────────────────────────

export type CertificateStatus = 'Verified' | 'Revoked'

export type HolderCertificate = {
  id: string
  title: string
  issuer: string
  icon: string
  status: CertificateStatus
  issued: string
  type: string
}

export const HOLDER_CERTIFICATES: HolderCertificate[] = [
  { id: 'CV-2026-001245', title: 'B.E. Computer Engineering', issuer: 'PCCOER', icon: '🎓', status: 'Verified', issued: 'June 2026', type: 'Degree' },
  { id: 'CV-2026-000987', title: 'Internship Certificate', issuer: 'ABC Technologies', icon: '💼', status: 'Verified', issued: 'May 2026', type: 'Internship' },
  { id: 'CV-2025-004521', title: 'Data Structures & Algorithms', issuer: 'NPTEL', icon: '📘', status: 'Verified', issued: 'Dec 2025', type: 'Course' },
  { id: 'CV-2025-003310', title: 'Cloud Computing Fundamentals', issuer: 'AWS Academy', icon: '☁️', status: 'Verified', issued: 'Oct 2025', type: 'Training' },
  { id: 'CV-2025-002187', title: 'Hackathon Winner — SIH 2025', issuer: 'Smart India Hackathon', icon: '🏆', status: 'Verified', issued: 'Sep 2025', type: 'Other' },
  { id: 'CV-2024-009911', title: 'Web Development Bootcamp', issuer: 'XYZ Corp', icon: '💻', status: 'Revoked', issued: 'Jan 2024', type: 'Training' },
]

// ── holderApi.ts types ────────────────────────────────────────────────────

export type Visibility = 'public' | 'unlisted' | 'private'
export type PdfDownloadPolicy = 'private' | 'link' | 'public'

export interface CredentialSharingSettings {
  visibility: Visibility
  pdfDownloadPolicy: PdfDownloadPolicy
  showRecipientName: boolean
  allowStructuredExport: boolean
}

export interface HolderCredential {
  claimId: number
  certificateId: string
  certificateNumber: string | null
  title: string
  course: string
  certificateType: string
  issueDate: string | null
  status: string
  institutionName: string | null
  icon: string
}

export interface HolderCredentialDetail {
  claimId: number
  certificate: {
    certificateId: string
    studentName: string
    course: string
    certificateType: string
    title: string
    grade: string | null
    issueDate: string | null
    expiryDate: string | null
    status: string
    revocationStatus: string
    blockchainTxHash: string | null
  }
  institutionName: string | null
  sharing: CredentialSharingSettings | null
}

export interface HolderShareLink {
  id: number
  url: string
  allowPdfDownload: boolean
  expiresAt: string
  revokedAt: string | null
  createdAt: string
}

export interface HolderInvitation {
  claimId: number
  certificateId: string
  title: string
  institutionName: string | null
  status: ClaimStatusLabel
}

export interface HolderDiscoverableCertificate {
  certificateId: string
  title: string
  institutionName: string | null
  issueDate: string | null
  expiryDate: string | null
}

export type ClaimStatusLabel =
  | 'Invitation pending'
  | 'Request pending'
  | 'Claimed'
  | 'Rejected'
  | 'Revoked'
  | 'Expired'

export const DEFAULT_SHARING: CredentialSharingSettings = {
  visibility: 'unlisted',
  pdfDownloadPolicy: 'private',
  showRecipientName: false,
  allowStructuredExport: true,
}

// ── Wallet (My Certificates / Share) ──────────────────────────────────────

const ISSUE_DATES: Record<string, string> = {
  'CV-2026-001245': '2026-06-15',
  'CV-2026-000987': '2026-05-30',
  'CV-2025-004521': '2025-12-04',
  'CV-2025-003310': '2025-10-21',
  'CV-2025-002187': '2025-09-12',
  'CV-2024-009911': '2024-01-18',
}

export const HOLDER_CREDENTIALS: HolderCredential[] = HOLDER_CERTIFICATES.map((certificate, index) => ({
  claimId: index + 1,
  certificateId: certificate.id,
  certificateNumber: null,
  title: certificate.title,
  course: certificate.title,
  certificateType: certificate.type,
  issueDate: ISSUE_DATES[certificate.id] ?? null,
  status: certificate.status === 'Revoked' ? 'revoked' : 'verified',
  institutionName: certificate.issuer,
  icon: certificate.icon,
}))

export function getMockCredentialDetail(certificateId: string): HolderCredentialDetail | null {
  const credential = HOLDER_CREDENTIALS.find(item => item.certificateId === certificateId)
  if (!credential) return null
  const revoked = credential.status === 'revoked'
  return {
    claimId: credential.claimId,
    certificate: {
      certificateId: credential.certificateId,
      studentName: 'Atharv Sharma',
      course: credential.course,
      certificateType: credential.certificateType,
      title: credential.title,
      grade: null,
      issueDate: credential.issueDate,
      expiryDate: null,
      status: credential.status,
      revocationStatus: revoked ? 'revoked' : 'active',
      blockchainTxHash: revoked ? null : `0x${credential.certificateId.replace(/\D/g, '')}9f3ab27c41e0d58b6a1c2e7f94d03b8e5a6c1f72d4`,
    },
    institutionName: credential.institutionName,
    sharing: DEFAULT_SHARING,
  }
}

export const INITIAL_SHARE_LINKS: Record<string, HolderShareLink[]> = {
  'CV-2026-001245': [
    { id: 101, url: 'https://certifyvault.com/share/8fK92xLq71QmP4', allowPdfDownload: false, createdAt: '2026-12-14T10:20:00.000Z', expiresAt: '2027-01-13T10:20:00.000Z', revokedAt: null },
    { id: 102, url: 'https://certifyvault.com/share/2bN7cVx0LpR9Ts', allowPdfDownload: true, createdAt: '2026-11-02T09:05:00.000Z', expiresAt: '2026-11-09T09:05:00.000Z', revokedAt: null },
    { id: 103, url: 'https://certifyvault.com/share/Qe41mZy8WkJd3H', allowPdfDownload: false, createdAt: '2026-10-21T15:40:00.000Z', expiresAt: '2026-11-20T15:40:00.000Z', revokedAt: '2026-10-25T08:00:00.000Z' },
  ],
}

// ── Home ──────────────────────────────────────────────────────────────────

export const HOME_RECENT_ACTIVITY = [
  { icon: 'checkmark-circle-outline' as const, color: '#1AAE5F', bg: '#E8F9EF', text: 'Certificate verified by ABC Technologies', time: '2 hrs ago' },
  { icon: 'link-outline' as const, color: '#0050F5', bg: '#EAF1FF', text: 'Certificate shared with XYZ Corp', time: '1 day ago' },
  { icon: 'checkmark-circle-outline' as const, color: '#1AAE5F', bg: '#E8F9EF', text: 'Certificate verified by PQR Industries', time: '3 days ago' },
]

// ── Verification ──────────────────────────────────────────────────────────

export type VerificationStatus = 'verified' | 'pending' | 'failed'

export interface VerificationRequest {
  id: string
  verifier: string
  certificate: string
  requestedAt: string
  status: VerificationStatus
  timestamp: string
}

export const HOLDER_VERIFICATIONS: VerificationRequest[] = [
  { id: 'VR-2026-001', verifier: 'ABC Technologies', certificate: 'B.E. Computer Engineering', requestedAt: '12 Aug 2026', status: 'verified', timestamp: '12 Aug 2026, 2:30 PM' },
  { id: 'VR-2026-002', verifier: 'XYZ Corporation', certificate: 'Internship Certificate', requestedAt: '11 Aug 2026', status: 'verified', timestamp: '11 Aug 2026, 10:15 AM' },
  { id: 'VR-2026-003', verifier: 'PQR Industries', certificate: 'Cloud Computing Fundamentals', requestedAt: '10 Aug 2026', status: 'pending', timestamp: '10 Aug 2026, 4:45 PM' },
  { id: 'VR-2026-004', verifier: 'Unknown Verifier', certificate: 'Training Certificate', requestedAt: '3 Aug 2026', status: 'failed', timestamp: '3 Aug 2026, 9:20 AM' },
]

// ── Claim credentials ─────────────────────────────────────────────────────

export const MOCK_OTP = '123456'
export const MOCK_CLAIM_CODE = 'CVCLM-7Q2KD-91XPA-4TR8M'

export const MOCK_CLAIM_CODE_CERTIFICATE: HolderDiscoverableCertificate = {
  certificateId: 'CV-2026-002318',
  title: 'Machine Learning Specialization',
  institutionName: 'PCCOER',
  issueDate: '2026-11-28',
  expiryDate: null,
}

export const MOCK_EMAIL_CERTIFICATES: HolderDiscoverableCertificate[] = [
  { certificateId: 'CV-2026-003104', title: 'Full Stack Development Program', institutionName: 'ABC Technologies', issueDate: '2026-10-05', expiryDate: null },
  { certificateId: 'CV-2026-003377', title: 'Cyber Security Essentials', institutionName: 'NPTEL', issueDate: '2026-09-18', expiryDate: '2029-09-18' },
]

export const MOCK_INSTITUTIONS = ['PCCOER', 'ABC Technologies', 'NPTEL', 'AWS Academy', 'Smart India Hackathon']

export const MOCK_REFERENCE_MATCH = 'PCCOER-2026-0457'

export const MOCK_INSTITUTION_CERTIFICATE: HolderDiscoverableCertificate = {
  certificateId: 'CV-2026-004457',
  title: 'Final Year Project Excellence Award',
  institutionName: 'PCCOER',
  issueDate: '2026-07-02',
  expiryDate: null,
}

export const INITIAL_CLAIM_STATUSES: HolderInvitation[] = [
  { claimId: 1, certificateId: 'CV-2026-001245', title: 'B.E. Computer Engineering', institutionName: 'PCCOER', status: 'Claimed' },
  { claimId: 7, certificateId: 'CV-2026-002901', title: 'Advanced Cloud Architecture', institutionName: 'AWS Academy', status: 'Invitation pending' },
  { claimId: 8, certificateId: 'CV-2026-002750', title: 'Research Internship', institutionName: 'ABC Technologies', status: 'Request pending' },
  { claimId: 9, certificateId: 'CV-2025-001876', title: 'Python for Data Science', institutionName: 'NPTEL', status: 'Expired' },
]

// ── Raise issue (Website/src/data/raiseIssueMockData.ts) ──────────────────

export const RAISE_ISSUE_CERTIFICATES = HOLDER_CERTIFICATES.map(certificate => ({
  id: certificate.id,
  title: certificate.title,
  issuer: certificate.issuer,
  issueDate: certificate.issued,
  status: certificate.status,
  icon: certificate.icon,
}))

export const RAISE_ISSUE_TYPES = ['Wrong name', 'Wrong date', 'Wrong course or degree', 'Wrong grade or marks', 'Other'] as const
export type RaiseIssueType = (typeof RAISE_ISSUE_TYPES)[number]
export type RaisedIssueStatus = 'Pending' | 'In review' | 'Resolved' | 'Rejected'

export interface RaisedIssue {
  id: string
  certificateName: string
  issueType: RaiseIssueType
  date: string
  status: RaisedIssueStatus
}

export const INITIAL_RAISED_ISSUES: RaisedIssue[] = [
  { id: 'issue-1', certificateName: 'B.E. Computer Engineering', issueType: 'Wrong date', date: 'Dec 12, 2026', status: 'Pending' },
  { id: 'issue-2', certificateName: 'Data Structures & Algorithms', issueType: 'Wrong grade or marks', date: 'Dec 8, 2026', status: 'In review' },
  { id: 'issue-3', certificateName: 'Internship Certificate', issueType: 'Wrong name', date: 'Nov 24, 2026', status: 'Resolved' },
  { id: 'issue-4', certificateName: 'Cloud Computing Fundamentals', issueType: 'Other', date: 'Nov 10, 2026', status: 'Rejected' },
]

// ── Settings ──────────────────────────────────────────────────────────────

export const MOCK_HOLDER_PROFILE = {
  fullName: 'Atharv Sharma',
  email: 'atharv@example.com',
}

export interface PasskeyRecord {
  id: number
  deviceName: string | null
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export const INITIAL_PASSKEYS: PasskeyRecord[] = [
  { id: 1, deviceName: 'Pixel 8 Pro', createdAt: '2026-09-14T08:12:00.000Z', lastUsedAt: '2026-12-19T18:40:00.000Z', revokedAt: null },
  { id: 2, deviceName: 'Personal laptop', createdAt: '2026-06-02T11:30:00.000Z', lastUsedAt: '2026-11-28T09:15:00.000Z', revokedAt: null },
  { id: 3, deviceName: null, createdAt: '2026-03-21T16:05:00.000Z', lastUsedAt: null, revokedAt: '2026-05-01T10:00:00.000Z' },
]

// ── Legacy exports kept for app/(holder)/activity.tsx (no website page) ───

export const HOLDER_ACTIVITY = [
  { icon: 'checkmark-circle-outline' as const, color: '#1AAE5F', bg: '#E8F9EF', text: 'Certificate verified', detail: 'ABC Technologies', date: '12 Aug 2026' },
  { icon: 'link-outline' as const, color: '#0050F5', bg: '#EAF1FF', text: 'Certificate shared', detail: 'XYZ Corporation', date: '11 Aug 2026' },
  { icon: 'checkmark-circle-outline' as const, color: '#1AAE5F', bg: '#E8F9EF', text: 'Certificate verified', detail: 'PQR Industries', date: '10 Aug 2026' },
  { icon: 'create-outline' as const, color: '#C98A00', bg: '#FFF6E5', text: 'Share link expired', detail: 'XYZ Corporation', date: '8 Aug 2026' },
  { icon: 'shield-outline' as const, color: '#E5484D', bg: '#FDEDEE', text: 'Certificate revoked by issuer', detail: 'Web Development Bootcamp', date: '3 Aug 2026' },
]

export const VERIFICATION_REQUESTS = [
  { id: 'VR-2026-001', verifier: 'ABC Technologies', certificate: 'B.E. Computer Engineering', date: '12 Aug 2026', status: 'Verified' as const },
  { id: 'VR-2026-002', verifier: 'XYZ Corporation', certificate: 'Internship Certificate', date: '11 Aug 2026', status: 'Verified' as const },
  { id: 'VR-2026-003', verifier: 'PQR Industries', certificate: 'Cloud Computing Fundamentals', date: '10 Aug 2026', status: 'Pending' as const },
  { id: 'VR-2026-004', verifier: 'Unknown Verifier', certificate: 'Training Certificate', date: '3 Aug 2026', status: 'Failed' as const },
]

export const ACTIVE_SHARES = [
  { employer: 'ABC Technologies', purpose: 'Job Application', created: '12 Aug 2026', expires: '19 Aug 2026', status: 'Active' as const },
  { employer: 'XYZ Corporation', purpose: 'Background Verification', created: '1 Aug 2026', expires: '8 Aug 2026', status: 'Expired' as const },
]

// ── Helpers ───────────────────────────────────────────────────────────────

export function formatDate(value: string | null) {
  if (!value) return 'Not provided'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatDateTime(value: string) {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function maskEmail(email: string) {
  const [name, domain] = email.trim().split('@')
  if (!name || !domain) return email
  return `${name[0]}${'•'.repeat(Math.max(2, name.length - 1))}@${domain}`
}

// ── Mock institution search (Claim credentials, section 3) ────────────────

export type InstitutionSearchCriteria = {
  institutionName: string
  institutionReference?: string
  holderFullName?: string
  prn?: string
  seatNumber?: string
  dateOfBirth?: string
  motherName?: string
}

/**
 * Stand-in for searchHolderCertificatesByInstitution:
 *   - reference MOCK_REFERENCE_MATCH at PCCOER → one certificate
 *   - full name "Atharv Sharma" with a PRN or seat number → one certificate
 *   - full name "Atharv Sharma" with only date of birth / mother's name → two (ambiguous)
 *   - anything else → none
 */
export function mockInstitutionSearch(criteria: InstitutionSearchCriteria): HolderDiscoverableCertificate[] {
  const atInstitution = { ...MOCK_INSTITUTION_CERTIFICATE, institutionName: criteria.institutionName }
  if (criteria.institutionReference !== undefined) {
    return criteria.institutionName === 'PCCOER' && criteria.institutionReference.trim().toUpperCase() === MOCK_REFERENCE_MATCH
      ? [atInstitution]
      : []
  }
  if ((criteria.holderFullName ?? '').trim().toLowerCase() !== 'atharv sharma') return []
  if (criteria.prn?.trim() || criteria.seatNumber?.trim()) return [atInstitution]
  return [atInstitution, { ...atInstitution, certificateId: 'CV-2026-004458', title: 'Semester VII Grade Card' }]
}

/**
 * Local mock data for the Issuer dashboard.
 *
 * The types mirror the website's `certificateApi`, `issuerLifecycleApi` and
 * `templateApi` responses, so these arrays can be swapped for real API
 * results during the integration phase without changing screen code.
 */

// ─── Types (mirroring the website API) ────────────────────────────────────────

export type CertificateStatus =
  | 'pending_registration'
  | 'issued'
  | 'registration_failed'
  | 'revocation_pending'
  | 'revoked'
  | 'expired'

export type ChainStatus = 'not_submitted' | 'submitted' | 'confirmed' | 'failed'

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
  registrationStatus: ChainStatus
  revocationStatus: ChainStatus
  revocationReason: string | null
  verificationUrl: string | null
  issuedAt: string | null
}

/** Local-only links the backend keeps in separate tables (recipient and bulk job). */
export interface MockCertificate extends CertificateRecord {
  recipientId: number | null
  bulkJobId: number | null
}

export interface IssuerCertificateStats {
  total: number
  issued: number
  pendingRegistration: number
  failedRegistration: number
  revoked: number
  issuedThisMonth: number
}

export interface IssuerRecipient {
  id: number
  recipientName: string
  institutionReference: string | null
  email: string | null
  emailVerifiedAt: string | null
  createdAt: string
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
  skippedWithoutEmail: number
  skippedNotIssued: number
}

export interface BulkJob {
  id: number
  createdAt: string
  status: 'queued' | 'processing' | 'completed' | 'completed_with_errors' | 'failed'
}

export interface IssuerClaimRequest {
  id: number
  certificateId: string
  studentName: string
  title: string
  status: string
  claimMethod: string
  evidenceCategory: string | null
  decisionReason: string | null
  createdAt: string
}

export interface CertificateAuditRecord {
  id: number
  certificateId: string
  action: string
  metadata: Record<string, string | number | null> | null
  createdAt: string
}

export type TemplateFieldType = 'text' | 'date' | 'image' | 'qrcode'

/** One pdfme schema field, reduced to what the mobile field editor needs. */
export interface TemplateField {
  id: string
  name: string
  type: TemplateFieldType
  /** Static fields keep their designed content; dynamic ones are filled at issuance. */
  readOnly: boolean
  content: string
}

export interface CertificateTemplate {
  id: number
  templateName: string
  description: string | null
  documentType: 'semester_result' | 'degree_certificate'
  pageSize: 'A4' | 'A3' | 'LETTER' | 'CUSTOM'
  orientation: 'portrait' | 'landscape'
  pageWidth: number
  pageHeight: number
  status: 'draft' | 'active' | 'archived'
  createdAt: string
  updatedAt: string
  /** Name of the uploaded base PDF, when one exists. */
  basePdfName: string | null
  fields: TemplateField[]
}

export type IssueStatus = 'New' | 'Under review' | 'Resolved' | 'Declined'

export interface CertificateIssue {
  id: string
  holder: string
  email: string
  certificateId: string
  credential: string
  category: string
  description: string
  submittedAt: string
  status: IssueStatus
  priority: 'High' | 'Normal'
  attachments: { name: string; type: string; size: string }[]
}

export interface IssuerSettings {
  fullName: string
  email: string
  institutionName: string
  avatarUri: string | null
  twoFactorEnabled: boolean
}

// ─── Labels and colours shared by the issuer screens ─────────────────────────

export const STATUS_LABELS: Record<CertificateStatus, string> = {
  issued: 'Issued',
  pending_registration: 'Pending',
  registration_failed: 'Registration failed',
  revocation_pending: 'Revocation pending',
  revoked: 'Revoked',
  expired: 'Expired',
}

export const CERTIFICATE_TYPES: { value: string; label: string }[] = [
  { value: 'degree', label: 'Degree' },
  { value: 'diploma', label: 'Diploma' },
  { value: 'bonafide', label: 'Bonafide' },
  { value: 'course', label: 'Course' },
  { value: 'internship', label: 'Internship' },
  { value: 'training', label: 'Training' },
  { value: 'achievement', label: 'Achievement' },
  { value: 'custom', label: 'Custom' },
]

export const REVOKE_REASONS = [
  'Incorrect information',
  'Certificate issued in error',
  'Fraud identified',
  'Duplicate certificate',
  'Student disciplinary or legal reason',
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Deterministic hex string, so mock hashes stay stable between reloads. */
export function fakeHex(seed: string, length: number) {
  let h = 2166136261
  let out = ''
  for (let i = 0; out.length < length; i += 1) {
    h ^= seed.charCodeAt(i % seed.length) + i
    h = Math.imul(h, 16777619) >>> 0
    out += h.toString(16).padStart(8, '0')
  }
  return out.slice(0, length)
}

export function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const VERIFY_BASE_URL = 'https://certifyvault.app/verify'

type Seed = [
  student: string,
  title: string,
  course: string,
  type: string,
  grade: string | null,
  issueDate: string,
  status: CertificateStatus,
  recipientId: number | null,
  bulkJobId: number | null,
  revocationReason?: string,
]

const SEEDS: Seed[] = [
  ['Aditi Rao', 'Bachelor of Technology', 'Computer Engineering', 'degree', '9.12 CGPA', '2026-12-18', 'issued', 1, null],
  ['Rohan Mehta', 'Bachelor of Technology', 'Mechanical Engineering', 'degree', '8.40 CGPA', '2026-12-17', 'issued', 2, null],
  ['Sneha Kulkarni', 'Internship Completion', 'Full-stack Development', 'internship', null, '2026-12-16', 'pending_registration', 3, null],
  ['Karan Shah', 'Bachelor of Technology', 'Electronics & Telecommunication', 'degree', '7.85 CGPA', '2026-12-15', 'registration_failed', 4, null],
  ['Priya Nair', 'Data Science Bootcamp', 'Applied Machine Learning', 'course', 'A', '2026-12-12', 'issued', 5, null],
  ['Arjun Patil', 'Bonafide Certificate', 'Third Year B.Tech', 'bonafide', null, '2026-12-10', 'revocation_pending', 6, null],
  ['Meera Iyer', 'Bachelor of Technology', 'Information Technology', 'degree', '9.40 CGPA', '2026-12-08', 'issued', 7, null],
  ['Vikram Singh', 'Cloud Fundamentals', 'AWS Practitioner Track', 'training', 'Pass', '2026-12-05', 'revoked', 8, null, 'Certificate issued in error'],
  ['Ananya Desai', 'Diploma in Design', 'Product Design', 'diploma', 'Distinction', '2026-11-28', 'issued', 9, 101],
  ['Siddharth Joshi', 'Diploma in Design', 'Product Design', 'diploma', 'First Class', '2026-11-28', 'issued', 10, 101],
  ['Neha Gupta', 'Diploma in Design', 'Product Design', 'diploma', 'First Class', '2026-11-28', 'issued', 11, 101],
  ['Rahul Verma', 'Diploma in Design', 'Product Design', 'diploma', 'Second Class', '2026-11-28', 'registration_failed', 12, 101],
  ['Ishaan Kapoor', 'Hackathon Winner', 'Smart India Hackathon 2026', 'achievement', null, '2026-11-20', 'issued', 13, null],
  ['Pooja Reddy', 'Bachelor of Technology', 'Civil Engineering', 'degree', '8.05 CGPA', '2026-11-14', 'revoked', 14, null, 'Fraud identified: Submitted documents were altered'],
  ['Aditya Kumar', 'Internship Completion', 'Embedded Systems', 'internship', null, '2026-11-02', 'issued', null, null],
  ['Kavya Menon', 'Data Science Bootcamp', 'Applied Machine Learning', 'course', 'A+', '2026-10-24', 'issued', null, 102],
  ['Harsh Agarwal', 'Data Science Bootcamp', 'Applied Machine Learning', 'course', 'B+', '2026-10-24', 'issued', null, 102],
  ['Tanvi Bhat', 'Data Science Bootcamp', 'Applied Machine Learning', 'course', 'A', '2026-10-24', 'issued', null, 102],
  ['Nikhil Rane', 'Bachelor of Technology', 'Computer Engineering', 'degree', '6.90 CGPA', '2026-09-30', 'expired', null, null],
  ['Shruti Pawar', 'Training Completion', 'Cyber Security Essentials', 'training', 'Pass', '2026-09-12', 'issued', null, null],
  ['Omkar Jadhav', 'Bonafide Certificate', 'Final Year B.Tech', 'bonafide', null, '2026-08-22', 'issued', null, null],
  ['Riya Chawla', 'Bachelor of Technology', 'Information Technology', 'degree', '8.75 CGPA', '2026-07-15', 'issued', null, null],
]

function registrationFor(status: CertificateStatus): ChainStatus {
  if (status === 'pending_registration') return 'submitted'
  if (status === 'registration_failed') return 'failed'
  return 'confirmed'
}

function revocationFor(status: CertificateStatus): ChainStatus {
  if (status === 'revocation_pending') return 'submitted'
  if (status === 'revoked') return 'confirmed'
  return 'not_submitted'
}

/** Builds a certificate record the way the backend returns it. */
export function buildCertificate(input: {
  id: number
  certificateId: string
  studentName: string
  title: string
  course: string
  certificateType: string
  grade: string | null
  issueDate: string
  expiryDate?: string | null
  certificateNumber?: string | null
  status: CertificateStatus
  revocationReason?: string | null
  recipientId?: number | null
  bulkJobId?: number | null
}): MockCertificate {
  const registrationStatus = registrationFor(input.status)
  const hasTx = registrationStatus === 'confirmed'
  return {
    id: input.id,
    certificateId: input.certificateId,
    certificateNumber: input.certificateNumber ?? null,
    studentName: input.studentName,
    course: input.course,
    certificateType: input.certificateType,
    title: input.title,
    grade: input.grade,
    issueDate: input.issueDate,
    expiryDate: input.expiryDate ?? null,
    status: input.status,
    certificateHash: fakeHex(`${input.certificateId}-pdf`, 64),
    blockchainTxHash: hasTx ? `0x${fakeHex(`${input.certificateId}-tx`, 64)}` : null,
    blockchainNetwork: hasTx ? 'Polygon Amoy' : null,
    contractAddress: hasTx ? '0x7a3F09b1C2d4E5f60718293aBcDeF0123456789a' : null,
    blockchainBlockNumber: hasTx ? String(18_400_000 + input.id * 137) : null,
    registrationStatus,
    revocationStatus: revocationFor(input.status),
    revocationReason: input.revocationReason ?? null,
    verificationUrl: hasTx ? `${VERIFY_BASE_URL}/${input.certificateId}?sig=${fakeHex(input.certificateId, 24)}` : null,
    issuedAt: input.status === 'pending_registration' || input.status === 'registration_failed' ? null : `${input.issueDate}T10:30:00.000Z`,
    recipientId: input.recipientId ?? null,
    bulkJobId: input.bulkJobId ?? null,
  }
}

export const INITIAL_CERTIFICATES: MockCertificate[] = SEEDS.map((seed, index) => {
  const [studentName, title, course, certificateType, grade, issueDate, status, recipientId, bulkJobId, revocationReason] = seed
  const id = SEEDS.length - index
  return buildCertificate({
    id,
    certificateId: `CV-2026-${String(1200 + id).padStart(5, '0')}`,
    certificateNumber: index % 3 === 0 ? `PCCOE/${2026}/${String(400 + id).padStart(4, '0')}` : null,
    studentName,
    title,
    course,
    certificateType,
    grade,
    issueDate,
    status,
    revocationReason: revocationReason ?? null,
    recipientId,
    bulkJobId,
  })
})

export const INITIAL_BULK_JOBS: BulkJob[] = [
  { id: 101, createdAt: '2026-11-28T09:12:00.000Z', status: 'completed_with_errors' },
  { id: 102, createdAt: '2026-10-24T14:40:00.000Z', status: 'completed' },
]

export const INITIAL_RECIPIENTS: IssuerRecipient[] = [
  { id: 1, recipientName: 'Aditi Rao', institutionReference: 'STU-2026-041', email: 'aditi.rao@example.edu', emailVerifiedAt: '2026-12-18T11:00:00.000Z', createdAt: '2026-12-01T08:00:00.000Z' },
  { id: 2, recipientName: 'Rohan Mehta', institutionReference: 'STU-2026-052', email: 'rohan.mehta@example.edu', emailVerifiedAt: null, createdAt: '2026-12-01T08:05:00.000Z' },
  { id: 3, recipientName: 'Sneha Kulkarni', institutionReference: 'INT-2026-007', email: 'sneha.k@example.edu', emailVerifiedAt: '2026-12-16T12:20:00.000Z', createdAt: '2026-12-02T09:00:00.000Z' },
  { id: 4, recipientName: 'Karan Shah', institutionReference: 'STU-2026-063', email: null, emailVerifiedAt: null, createdAt: '2026-12-02T09:30:00.000Z' },
  { id: 5, recipientName: 'Priya Nair', institutionReference: 'DSB-2026-014', email: 'priya.nair@example.edu', emailVerifiedAt: null, createdAt: '2026-12-03T10:00:00.000Z' },
  { id: 6, recipientName: 'Arjun Patil', institutionReference: 'STU-2027-118', email: 'arjun.patil@example.edu', emailVerifiedAt: '2026-12-10T15:00:00.000Z', createdAt: '2026-12-03T10:30:00.000Z' },
  { id: 7, recipientName: 'Meera Iyer', institutionReference: 'STU-2026-071', email: 'meera.iyer@example.edu', emailVerifiedAt: '2026-12-08T16:40:00.000Z', createdAt: '2026-12-04T11:00:00.000Z' },
  { id: 8, recipientName: 'Vikram Singh', institutionReference: null, email: 'vikram.singh@example.edu', emailVerifiedAt: null, createdAt: '2026-12-04T11:30:00.000Z' },
  { id: 9, recipientName: 'Ananya Desai', institutionReference: 'DES-2026-003', email: 'ananya.desai@example.edu', emailVerifiedAt: null, createdAt: '2026-11-28T09:12:00.000Z' },
  { id: 10, recipientName: 'Siddharth Joshi', institutionReference: 'DES-2026-004', email: 'sid.joshi@example.edu', emailVerifiedAt: null, createdAt: '2026-11-28T09:12:00.000Z' },
  { id: 11, recipientName: 'Neha Gupta', institutionReference: 'DES-2026-005', email: null, emailVerifiedAt: null, createdAt: '2026-11-28T09:12:00.000Z' },
  { id: 12, recipientName: 'Rahul Verma', institutionReference: 'DES-2026-006', email: 'rahul.verma@example.edu', emailVerifiedAt: null, createdAt: '2026-11-28T09:12:00.000Z' },
  { id: 13, recipientName: 'Ishaan Kapoor', institutionReference: null, email: 'ishaan.kapoor@example.edu', emailVerifiedAt: '2026-11-21T10:00:00.000Z', createdAt: '2026-11-20T10:00:00.000Z' },
  { id: 14, recipientName: 'Pooja Reddy', institutionReference: 'STU-2026-089', email: 'pooja.reddy@example.edu', emailVerifiedAt: '2026-11-15T09:00:00.000Z', createdAt: '2026-11-14T09:00:00.000Z' },
]

export const INITIAL_CLAIMS: IssuerClaimRequest[] = [
  { id: 301, certificateId: 'CV-2026-01222', studentName: 'Aditi Rao', title: 'Bachelor of Technology', status: 'requested', claimMethod: 'institution_search', evidenceCategory: 'institution_identification_pending_review', decisionReason: null, createdAt: '2026-12-19T08:45:00.000Z' },
  { id: 302, certificateId: 'CV-2026-01218', studentName: 'Priya Nair', title: 'Data Science Bootcamp', status: 'requested', claimMethod: 'institution_search', evidenceCategory: 'institution_reference_and_verified_email', decisionReason: null, createdAt: '2026-12-18T17:10:00.000Z' },
  { id: 303, certificateId: 'CV-2026-01216', studentName: 'Meera Iyer', title: 'Bachelor of Technology', status: 'claimed', claimMethod: 'issuer_invitation', evidenceCategory: null, decisionReason: null, createdAt: '2026-12-09T12:00:00.000Z' },
  { id: 304, certificateId: 'CV-2026-01210', studentName: 'Ishaan Kapoor', title: 'Hackathon Winner', status: 'requested', claimMethod: 'verified_email_discovery', evidenceCategory: null, decisionReason: null, createdAt: '2026-12-02T09:30:00.000Z' },
  { id: 305, certificateId: 'CV-2026-01221', studentName: 'Rohan Mehta', title: 'Bachelor of Technology', status: 'rejected', claimMethod: 'institution_search', evidenceCategory: 'institution_identification_pending_review', decisionReason: 'Seat number and date of birth did not match the registrar record.', createdAt: '2026-11-30T14:20:00.000Z' },
]

export const INITIAL_ISSUES: CertificateIssue[] = [
  {
    id: 'ISS-2048',
    holder: 'Maya Patel',
    email: 'maya.patel@email.com',
    certificateId: 'CV-2025-08421',
    credential: 'Bachelor of Computer Science',
    category: 'Incorrect information',
    description: 'My graduation date is listed as May 2024, but I completed my degree in December 2024. The credential itself is correct; could you update the date and issue a corrected certificate?',
    submittedAt: 'Dec 16, 2026',
    status: 'New',
    priority: 'High',
    attachments: [
      { name: 'official-transcript.pdf', type: 'PDF document', size: '1.8 MB' },
      { name: 'student-id-front.jpg', type: 'Image', size: '642 KB' },
    ],
  },
  {
    id: 'ISS-2047',
    holder: 'Jordan Lee',
    email: 'jordan.lee@email.com',
    certificateId: 'CV-2024-07193',
    credential: 'Project Management Professional',
    category: 'Name change',
    description: 'I recently changed my legal name and would like the name on my certificate updated to match my current government-issued ID.',
    submittedAt: 'Dec 15, 2026',
    status: 'Under review',
    priority: 'Normal',
    attachments: [{ name: 'name-change-document.pdf', type: 'PDF document', size: '934 KB' }],
  },
  {
    id: 'ISS-2046',
    holder: 'Aisha Rahman',
    email: 'aisha.rahman@email.com',
    certificateId: 'CV-2025-06380',
    credential: 'Data Analytics Certificate',
    category: 'Missing credential detail',
    description: 'The certificate is missing the distinction I received. I have attached the results letter showing that I graduated with distinction.',
    submittedAt: 'Dec 13, 2026',
    status: 'New',
    priority: 'Normal',
    attachments: [{ name: 'results-letter.png', type: 'Image', size: '1.1 MB' }],
  },
  {
    id: 'ISS-2044',
    holder: 'Noah Williams',
    email: 'noah.williams@email.com',
    certificateId: 'CV-2023-02814',
    credential: 'Advanced First Aid',
    category: 'Certificate not accessible',
    description: 'The public verification page says this certificate is unavailable. Please check that it is still active and correctly linked to my account.',
    submittedAt: 'Dec 10, 2026',
    status: 'Resolved',
    priority: 'Normal',
    attachments: [{ name: 'verification-error.png', type: 'Image', size: '388 KB' }],
  },
]

const field = (id: string, name: string, type: TemplateFieldType, readOnly: boolean, content = ''): TemplateField => ({ id, name, type, readOnly, content })

export const INITIAL_TEMPLATES: CertificateTemplate[] = [
  {
    id: 1,
    templateName: 'Degree Certificate 2026',
    description: 'Convocation degree certificate with registrar signature.',
    documentType: 'degree_certificate',
    pageSize: 'A4',
    orientation: 'landscape',
    pageWidth: 842,
    pageHeight: 595,
    status: 'active',
    createdAt: '2026-10-02T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    basePdfName: 'degree-blank-2026.pdf',
    fields: [
      field('f1', 'institutionName', 'text', true, 'Pimpri Chinchwad College of Engineering'),
      field('f2', 'studentName', 'text', false),
      field('f3', 'degreeName', 'text', false),
      field('f4', 'specialisation', 'text', false),
      field('f5', 'cgpa', 'text', false),
      field('f6', 'convocationDate', 'date', false),
      field('f7', 'registrarSignature', 'image', true, 'signature.png'),
      field('f8', 'verificationQr', 'qrcode', true),
    ],
  },
  {
    id: 2,
    templateName: 'Internship Completion',
    description: 'Training & placement cell internship letter.',
    documentType: 'degree_certificate',
    pageSize: 'A4',
    orientation: 'portrait',
    pageWidth: 595,
    pageHeight: 842,
    status: 'draft',
    createdAt: '2026-11-11T09:00:00.000Z',
    updatedAt: '2026-11-11T09:00:00.000Z',
    basePdfName: null,
    fields: [
      field('f1', 'studentName', 'text', false),
      field('f2', 'companyName', 'text', false),
      field('f3', 'duration', 'text', false),
    ],
  },
  {
    id: 3,
    templateName: 'Semester Grade Card',
    description: null,
    documentType: 'semester_result',
    pageSize: 'LETTER',
    orientation: 'portrait',
    pageWidth: 612,
    pageHeight: 792,
    status: 'archived',
    createdAt: '2026-06-20T09:00:00.000Z',
    updatedAt: '2026-08-02T09:00:00.000Z',
    basePdfName: 'grade-card.pdf',
    fields: [
      field('f1', 'studentName', 'text', false),
      field('f2', 'semester', 'text', false),
      field('f3', 'sgpa', 'text', false),
      field('f4', 'verificationQr', 'qrcode', true),
    ],
  },
]

export const INITIAL_AUDIT_LOGS: CertificateAuditRecord[] = [
  { id: 40, certificateId: 'CV-2026-01222', action: 'certificate.issued', metadata: { studentName: 'Aditi Rao', source: 'single' }, createdAt: '2026-12-18T10:30:00.000Z' },
  { id: 39, certificateId: 'CV-2026-01222', action: 'blockchain.registration_submitted', metadata: { network: 'Polygon Amoy' }, createdAt: '2026-12-18T10:29:40.000Z' },
  { id: 38, certificateId: 'CV-2026-01222', action: 'certificate.created', metadata: { templateId: null }, createdAt: '2026-12-18T10:29:30.000Z' },
  { id: 37, certificateId: 'CV-2026-01221', action: 'claim.invitation_queued', metadata: { channel: 'email' }, createdAt: '2026-12-17T12:05:00.000Z' },
  { id: 36, certificateId: 'CV-2026-01221', action: 'certificate.issued', metadata: { studentName: 'Rohan Mehta', source: 'single' }, createdAt: '2026-12-17T10:30:00.000Z' },
  { id: 35, certificateId: 'CV-2026-01219', action: 'blockchain.registration_failed', metadata: { error: 'RPC timeout after 30s' }, createdAt: '2026-12-15T10:31:00.000Z' },
  { id: 34, certificateId: 'CV-2026-01217', action: 'certificate.revocation_requested', metadata: { reason: 'Duplicate certificate' }, createdAt: '2026-12-14T09:00:00.000Z' },
  { id: 33, certificateId: 'CV-2026-01218', action: 'recipient.contact_verified', metadata: { recipientId: 5 }, createdAt: '2026-12-12T15:10:00.000Z' },
  { id: 32, certificateId: 'CV-2026-01215', action: 'certificate.revoked', metadata: { reason: 'Certificate issued in error' }, createdAt: '2026-12-06T13:00:00.000Z' },
  { id: 31, certificateId: 'CV-2026-01216', action: 'claim.completed', metadata: { claimMethod: 'issuer_invitation' }, createdAt: '2026-12-09T12:00:00.000Z' },
  { id: 30, certificateId: 'CV-2026-01214', action: 'certificate.issued', metadata: { source: 'bulk', jobId: 101 }, createdAt: '2026-11-28T09:20:00.000Z' },
  { id: 29, certificateId: 'CV-2026-01211', action: 'blockchain.registration_failed', metadata: { source: 'bulk', jobId: 101 }, createdAt: '2026-11-28T09:21:00.000Z' },
  { id: 28, certificateId: 'CV-2026-01209', action: 'certificate.revoked', metadata: { reason: 'Fraud identified' }, createdAt: '2026-11-18T11:00:00.000Z' },
  { id: 27, certificateId: 'CV-2026-01210', action: 'recipient.created', metadata: { recipientId: 13 }, createdAt: '2026-11-20T10:00:00.000Z' },
  { id: 26, certificateId: 'CV-2026-01204', action: 'certificate.expired', metadata: null, createdAt: '2026-10-01T00:00:00.000Z' },
]

export const INITIAL_SETTINGS: IssuerSettings = {
  fullName: 'Dr. Kavita Deshmukh',
  email: 'registrar@pccoepune.example.edu',
  institutionName: 'Pimpri Chinchwad College of Engineering',
  avatarUri: null,
  twoFactorEnabled: false,
}

/** Sample batch offered by "Load sample batch" on Bulk upload (includes two invalid rows on purpose). */
export const SAMPLE_BULK_CSV = [
  'studentName,recipientEmail,institutionReference,certificateNumber,title,course,grade,issueDate,expiryDate',
  'Aarav Kulkarni,aarav.k@example.edu,STU-2026-201,PCCOE/2026/0901,Bachelor of Technology,Computer Engineering,8.9 CGPA,2026-12-20,',
  'Diya Sharma,diya.sharma@example.edu,STU-2026-202,PCCOE/2026/0902,Bachelor of Technology,Information Technology,9.1 CGPA,2026-12-20,',
  'Kabir Malhotra,,STU-2026-203,PCCOE/2026/0903,Bachelor of Technology,Mechanical Engineering,7.6 CGPA,2026-12-20,',
  'Zoya Khan,zoya.khan@example.edu,STU-2026-204,PCCOE/2026/0902,Bachelor of Technology,Civil Engineering,8.2 CGPA,2026-12-20,',
  'Vihaan Rao,vihaan.rao@example.edu,STU-2026-205,PCCOE/2026/0905,Bachelor of Technology,Electronics,8.0 CGPA,20-12-2026,',
].join('\n')

/** Demo value: a single-issuance student name containing this word fails registration so the retry path can be tried. */
export const MOCK_FAIL_KEYWORD = 'fail'

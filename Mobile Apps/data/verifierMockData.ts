/**
 * Sample data for the Verifier dashboard (website: src/data/verifierMockData.ts
 * and the PublicCredentialPageData shape in src/utils/certificateApi.ts).
 * Everything here is made up: no value comes from the server or a blockchain.
 * Replace it with API responses during backend integration.
 */

// ─── Types ────────────────────────────────────────────────────────────────

export type VerificationStatus = 'verified' | 'review' | 'failed' | 'pending'
export type VerificationMethod = 'qr' | 'upload' | 'id'

export interface VerificationHistoryItem {
  id: string
  certificateId: string
  certificateType: string
  holderName: string
  institution: string
  status: VerificationStatus
  trustScore: number
  verifiedAt: string
  method: VerificationMethod
}

export interface VerifierStats {
  total: number
  verified: number
  review: number
  failed: number
}

export type BlockchainProofStatus = 'confirmed' | 'pending' | 'mismatch' | 'not_checked'

/** What a credential check returns. Same fields the website's result page shows. */
export interface CredentialCheckResult {
  certificateId: string
  valid: boolean
  status: string
  signedProofValid: boolean
  blockchainProofStatus: BlockchainProofStatus
  credential: {
    title: string
    issueDate: string | null
    institutionName: string | null
    recipientName?: string
  }
}

export interface VerifierPreferences {
  verificationAlerts: boolean
  emailUpdates: boolean
}

// ─── History, stats and chart ─────────────────────────────────────────────

export const MOCK_HISTORY: VerificationHistoryItem[] = [
  { id: 'h1', certificateId: 'CV-2026-001245', certificateType: 'B.Tech Certificate',     holderName: 'Arjun Mehta',  institution: 'ABC University',   status: 'verified', trustScore: 96, verifiedAt: '2 min ago',   method: 'upload' },
  { id: 'h2', certificateId: 'CV-2026-001198', certificateType: 'Internship Certificate', holderName: 'Priya Sharma', institution: 'TechCorp Ltd',     status: 'verified', trustScore: 91, verifiedAt: '18 min ago',  method: 'qr'     },
  { id: 'h3', certificateId: 'CV-2025-009871', certificateType: 'Diploma Certificate',    holderName: 'Unknown',      institution: 'XYZ College',      status: 'review',   trustScore: 23, verifiedAt: '1 hour ago',  method: 'upload' },
  { id: 'h4', certificateId: 'CV-2026-001102', certificateType: 'MBA Certificate',        holderName: 'Sarah Wilson', institution: 'Global B-School',  status: 'verified', trustScore: 88, verifiedAt: '3 hours ago', method: 'id'     },
  { id: 'h5', certificateId: 'CV-2026-001089', certificateType: 'Research Certificate',   holderName: 'Michael Chen', institution: 'IIT Research',     status: 'verified', trustScore: 94, verifiedAt: 'Yesterday',   method: 'qr'     },
  { id: 'h6', certificateId: 'CV-2025-008812', certificateType: 'Degree Certificate',     holderName: 'Riya Patel',   institution: 'State University', status: 'failed',   trustScore: 8,  verifiedAt: 'Yesterday',   method: 'upload' },
]

export const MOCK_STATS: VerifierStats = { total: 248, verified: 231, review: 11, failed: 6 }

export const MOCK_CHART_DATA = [
  { day: 'Mon', count: 12 },
  { day: 'Tue', count: 19 },
  { day: 'Wed', count: 8 },
  { day: 'Thu', count: 24 },
  { day: 'Fri', count: 31 },
  { day: 'Sat', count: 7 },
  { day: 'Sun', count: 5 },
]

// ─── Credential checks ────────────────────────────────────────────────────

const verified = { valid: true, status: 'verified', signedProofValid: true, blockchainProofStatus: 'confirmed' } as const

export const MOCK_CREDENTIAL_CHECKS: CredentialCheckResult[] = [
  { certificateId: 'CV-2026-001245', ...verified, credential: { title: 'Bachelor of Technology — Computer Engineering', issueDate: '2026-06-15', institutionName: 'ABC University', recipientName: 'Arjun Mehta' } },
  { certificateId: 'CV-2026-001198', ...verified, credential: { title: 'Internship Certificate', issueDate: '2026-05-30', institutionName: 'TechCorp Ltd', recipientName: 'Priya Sharma' } },
  { certificateId: 'CV-2026-001102', ...verified, credential: { title: 'MBA Certificate', issueDate: '2026-04-20', institutionName: 'Global B-School', recipientName: 'Sarah Wilson' } },
  { certificateId: 'CV-2026-001089', ...verified, credential: { title: 'Research Certificate', issueDate: '2026-04-02', institutionName: 'IIT Research', recipientName: 'Michael Chen' } },
  { certificateId: 'CV-2025-009871', valid: false, status: 'blockchain_unconfirmed', signedProofValid: true, blockchainProofStatus: 'pending', credential: { title: 'Diploma in Business Administration', issueDate: '2025-03-10', institutionName: 'XYZ College' } },
  { certificateId: 'CV-2025-008812', valid: false, status: 'integrity_mismatch', signedProofValid: false, blockchainProofStatus: 'mismatch', credential: { title: 'Degree Certificate', issueDate: '2025-01-18', institutionName: 'State University', recipientName: 'Riya Patel' } },
  { certificateId: 'CV-2025-007340', valid: false, status: 'revoked', signedProofValid: true, blockchainProofStatus: 'not_checked', credential: { title: 'Diploma Certificate', issueDate: '2024-11-05', institutionName: 'XYZ College' } },
]

/** Offered on the Verify page so each outcome can be tried. The last one is deliberately unknown. */
export const SAMPLE_CREDENTIAL_IDS = [
  { label: 'Verified', certificateId: 'CV-2026-001245' },
  { label: 'Incomplete', certificateId: 'CV-2025-009871' },
  { label: 'Failed', certificateId: 'CV-2025-008812' },
  { label: 'Not found', certificateId: 'CV-2026-000404' },
]

// ─── Profile ──────────────────────────────────────────────────────────────

export const DEFAULT_PREFERENCES: VerifierPreferences = { verificationAlerts: true, emailUpdates: true }

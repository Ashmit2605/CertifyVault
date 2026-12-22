/**
 * Credential parsing and the sample check behind Verify and Bulk verify.
 * Parsing follows the website (src/utils/credentialReference.ts and
 * bulkVerificationCsv.ts). `checkSampleCredential` only looks up local sample
 * data; it verifies nothing and makes no request.
 */
import { MOCK_CREDENTIAL_CHECKS, type CredentialCheckResult } from '@/data/verifierMockData'
import { parseCsv } from '@/components/issuer/bulkCsv'

export const MAX_BULK_VERIFICATIONS = 50
export const MAX_BULK_CSV_BYTES = 1024 * 1024

export type CredentialReference = { certificateId: string; shareToken?: string }
export type BulkReference = { lineNumber: number; value: string }
export type BulkResult = {
  lineNumber: number
  input: string
  certificateId?: string
  result?: CredentialCheckResult
  error?: string
}

export function parseCredentialReference(value: string): CredentialReference {
  const trimmed = value.trim()
  if (!trimmed) throw new Error('Enter a certificate ID or paste its credential QR link.')

  let certificateId = trimmed
  let shareToken: string | undefined

  if (/^https?:\/\//i.test(trimmed)) {
    let segments: string[]
    try {
      const url = new URL(trimmed)
      segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
      shareToken = url.searchParams.get('share') ?? undefined
    } catch {
      throw new Error('The credential link is not a valid URL.')
    }
    const index = segments.lastIndexOf('credentials')
    if (index < 0 || !segments[index + 1]) {
      throw new Error('Paste a CertifyVault credential link or enter its certificate ID.')
    }
    certificateId = segments[index + 1]
  }

  certificateId = certificateId.trim().toUpperCase()
  if (!/^[A-Z0-9-]{8,100}$/.test(certificateId)) {
    throw new Error('Enter a valid certificate ID or paste its credential link.')
  }
  return { certificateId, shareToken }
}

/** Looks an ID up in the sample data after a short delay, so loading states show. */
export async function checkSampleCredential(certificateId: string, delayMs = 900): Promise<CredentialCheckResult> {
  await new Promise(resolve => setTimeout(resolve, delayMs))
  const match = MOCK_CREDENTIAL_CHECKS.find(item => item.certificateId === certificateId)
  if (!match) throw new Error('Credential not found in the sample data.')
  return match
}

const ID_HEADERS = ['certificate_id', 'certificateid', 'credential_id', 'credentialid', 'id']
const URL_HEADERS = ['credential_url', 'credentialurl', 'qr_url', 'qrurl', 'url', 'link']
const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[\s-]/g, '_')

export function parseBulkCredentialCsv(csv: string): BulkReference[] {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''))
  if (rows.length === 0) throw new Error('The CSV is empty.')

  const headers = rows[0].map(normalizeHeader)
  const idColumn = headers.findIndex(header => ID_HEADERS.includes(header))
  const urlColumn = headers.findIndex(header => URL_HEADERS.includes(header))
  const hasHeader = idColumn >= 0 || urlColumn >= 0

  const references = (hasHeader ? rows.slice(1) : rows).flatMap((values, index) => {
    const value = hasHeader ? values[urlColumn] || values[idColumn] || '' : values[0] ?? ''
    return value ? [{ lineNumber: index + (hasHeader ? 2 : 1), value }] : []
  })

  if (references.length === 0) throw new Error('No certificate IDs or credential URLs were found in the CSV.')
  if (references.length > MAX_BULK_VERIFICATIONS) {
    throw new Error(`A batch can contain at most ${MAX_BULK_VERIFICATIONS} credentials.`)
  }
  return references
}

/** Hides the private share token of a credential link before it is shown or exported. */
export function safeReference(value: string) {
  return value.replace(/([?&]share=)[^&#]*/gi, '$1[redacted]')
}

export const statusText = (status: string) => status.replace(/_/g, ' ')

export function buildCsv(rows: (string | number)[][]) {
  return rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n')
}

export function bulkResultsCsv(results: BulkResult[]) {
  return buildCsv([
    ['CSV row', 'Input', 'Certificate ID', 'Outcome', 'Credential status', 'Signed proof', 'Blockchain proof', 'Error'],
    ...results.map(({ lineNumber, input, certificateId, result, error }) => [
      lineNumber,
      safeReference(input),
      certificateId ?? '',
      result ? (result.valid ? 'verified' : 'not_verified') : 'error',
      result?.status ?? '',
      result ? (result.signedProofValid ? 'valid' : 'invalid') : '',
      result?.blockchainProofStatus ?? '',
      error ?? '',
    ]),
  ])
}

/**
 * In-memory state shared by the Issuer screens during the frontend-only
 * phase. Every mutator stands in for one website API call (named in its
 * comment) and is the place to swap in the real request during integration.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useCurrentProfile } from '@/components/auth/RequireAuth'
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_BULK_JOBS,
  INITIAL_CERTIFICATES,
  INITIAL_CLAIMS,
  INITIAL_ISSUES,
  INITIAL_RECIPIENTS,
  INITIAL_SETTINGS,
  INITIAL_TEMPLATES,
  MOCK_FAIL_KEYWORD,
  buildCertificate,
  type BulkAttestationResult,
  type BulkJob,
  type CertificateAuditRecord,
  type CertificateIssue,
  type CertificateTemplate,
  type IssueStatus,
  type IssuerCertificateStats,
  type IssuerClaimRequest,
  type IssuerRecipient,
  type IssuerSettings,
  type MockCertificate,
} from '@/data/issuerMockData'

export type IssueInput = {
  studentName: string
  email: string | null
  institutionReference: string | null
  certificateNumber: string | null
  certificateType: string
  title: string
  course: string
  grade: string | null
  issueDate: string
  expiryDate: string | null
  /** The issuer ticked the email attestation box. */
  emailAttested: boolean
  templateId?: number | null
  bulkJobId?: number | null
  /** Forces a registration failure (bulk demo rows); single issuance uses MOCK_FAIL_KEYWORD. */
  failRegistration?: boolean
}

type IssuerStore = {
  certificates: MockCertificate[]
  stats: IssuerCertificateStats
  recipients: IssuerRecipient[]
  bulkJobs: BulkJob[]
  claims: IssuerClaimRequest[]
  issues: CertificateIssue[]
  templates: CertificateTemplate[]
  auditLogs: CertificateAuditRecord[]
  settings: IssuerSettings
  /** Certificate IDs with a queued claim invitation. */
  invitations: string[]

  issueCertificate: (input: IssueInput) => string
  retryRegistration: (certificateId: string) => void
  retryAllFailed: () => number
  revokeCertificate: (certificateId: string, reason: string) => void
  retryRevocation: (certificateId: string) => void
  queueInvitation: (certificateId: string) => void

  addRecipient: (input: { recipientName: string; email: string | null; institutionReference: string | null }) => void
  attestRecipient: (recipientId: number, evidence: string) => void
  createBulkJob: () => number
  finishBulkJob: (jobId: number, status: BulkJob['status']) => void
  attestBulkJob: (jobId: number, evidence: string) => BulkAttestationResult

  decideClaim: (claimId: number, decision: 'approve' | 'reject', reason: string) => void
  setIssueStatus: (issueId: string, status: IssueStatus) => void

  createTemplate: (input: Omit<CertificateTemplate, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'fields'>) => number
  saveTemplate: (template: CertificateTemplate) => void
  duplicateTemplate: (templateId: number) => void
  deleteTemplate: (templateId: number) => void
  setTemplateStatus: (templateId: number, status: CertificateTemplate['status']) => void

  saveSettings: (next: Partial<IssuerSettings>) => void
}

const Ctx = createContext<IssuerStore | null>(null)

const now = () => new Date().toISOString()
const certIdFor = (id: number) => `CV-2026-${String(1200 + id).padStart(5, '0')}`

export function templateHasQrCode(template: CertificateTemplate) {
  return template.fields.some(f => f.type === 'qrcode')
}

export function IssuerStoreProvider({ children }: { children: ReactNode }) {
  const [certificates, setCertificates] = useState<MockCertificate[]>(INITIAL_CERTIFICATES)
  const [recipients, setRecipients] = useState<IssuerRecipient[]>(INITIAL_RECIPIENTS)
  const [bulkJobs, setBulkJobs] = useState<BulkJob[]>(INITIAL_BULK_JOBS)
  const [claims, setClaims] = useState<IssuerClaimRequest[]>(INITIAL_CLAIMS)
  const [issues, setIssues] = useState<CertificateIssue[]>(INITIAL_ISSUES)
  const [templates, setTemplates] = useState<CertificateTemplate[]>(INITIAL_TEMPLATES)
  const [auditLogs, setAuditLogs] = useState<CertificateAuditRecord[]>(INITIAL_AUDIT_LOGS)
  const profile = useCurrentProfile()
  // Start from the signed-in account where it has values; mock values fill the gaps.
  const [settings, setSettings] = useState<IssuerSettings>(() => ({
    ...INITIAL_SETTINGS,
    fullName: `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim() || INITIAL_SETTINGS.fullName,
    email: profile.email || INITIAL_SETTINGS.email,
    institutionName: profile.institutionName || INITIAL_SETTINGS.institutionName,
  }))
  const [invitations, setInvitations] = useState<string[]>([])

  // ID counters and the latest lists, for mutators called from timers (bulk queue).
  const counters = useRef({ certificate: 100, recipient: 100, job: 200, audit: 100, template: 10 })
  const latest = useRef({ certificates, recipients })
  useEffect(() => {
    latest.current = { certificates, recipients }
  }, [certificates, recipients])

  const log = useCallback((certificateId: string, action: string, metadata: CertificateAuditRecord['metadata'] = null) => {
    const id = counters.current.audit++
    setAuditLogs(list => [{ id, certificateId, action, metadata, createdAt: now() }, ...list])
  }, [])

  const patchCertificate = useCallback((certificateId: string, patch: (cert: MockCertificate) => MockCertificate) => {
    setCertificates(list => list.map(cert => (cert.certificateId === certificateId ? patch(cert) : cert)))
  }, [])

  /** POST /certificates (single) or one row of a bulk import. */
  const issueCertificate = useCallback((input: IssueInput) => {
    const id = counters.current.certificate++
    const certificateId = certIdFor(id)

    let recipientId: number | null = null
    if (input.email || input.institutionReference) {
      const existing = latest.current.recipients.find(r =>
        (input.email && r.email?.toLowerCase() === input.email.toLowerCase()) ||
        (input.institutionReference && r.institutionReference === input.institutionReference))
      if (existing) {
        recipientId = existing.id
        if (input.emailAttested && !existing.emailVerifiedAt) {
          setRecipients(list => list.map(r => (r.id === existing.id ? { ...r, emailVerifiedAt: now() } : r)))
        }
      } else {
        recipientId = counters.current.recipient++
        const created: IssuerRecipient = {
          id: recipientId,
          recipientName: input.studentName,
          email: input.email,
          institutionReference: input.institutionReference,
          emailVerifiedAt: input.email && input.emailAttested ? now() : null,
          createdAt: now(),
        }
        setRecipients(list => [created, ...list])
      }
    }

    const fails = input.failRegistration ?? input.studentName.toLowerCase().includes(MOCK_FAIL_KEYWORD)
    const record = buildCertificate({
      id,
      certificateId,
      studentName: input.studentName,
      title: input.title,
      course: input.course,
      certificateType: input.certificateType,
      grade: input.grade,
      issueDate: input.issueDate,
      expiryDate: input.expiryDate,
      certificateNumber: input.certificateNumber,
      status: fails ? 'registration_failed' : 'issued',
      recipientId,
      bulkJobId: input.bulkJobId ?? null,
    })
    setCertificates(list => [record, ...list])
    log(certificateId, 'certificate.created', { templateId: input.templateId ?? null, source: input.bulkJobId ? 'bulk' : 'single' })
    log(certificateId, fails ? 'blockchain.registration_failed' : 'certificate.issued', { studentName: input.studentName })
    return certificateId
  }, [log])

  /** POST /certificates/:id/retry-registration. In the mock a retry always confirms. */
  const retryRegistration = useCallback((certificateId: string) => {
    patchCertificate(certificateId, cert => {
      if (cert.status !== 'registration_failed' && cert.status !== 'pending_registration') return cert
      const confirmed = buildCertificate({ ...cert, issueDate: cert.issueDate ?? '', status: 'issued' })
      return { ...confirmed, issuedAt: now() }
    })
    log(certificateId, 'blockchain.registration_submitted', { retry: 1 })
  }, [log, patchCertificate])

  const retryAllFailed = useCallback(() => {
    const failed = latest.current.certificates.filter(c => c.status === 'registration_failed')
    failed.forEach(c => retryRegistration(c.certificateId))
    return failed.length
  }, [retryRegistration])

  /** POST /certificates/:id/revoke. Lands in revocation_pending until the chain confirms. */
  const revokeCertificate = useCallback((certificateId: string, reason: string) => {
    patchCertificate(certificateId, cert => ({ ...cert, status: 'revocation_pending', revocationStatus: 'submitted', revocationReason: reason }))
    log(certificateId, 'certificate.revocation_requested', { reason })
  }, [log, patchCertificate])

  /** POST /certificates/:id/retry-revocation. In the mock the check confirms the revocation. */
  const retryRevocation = useCallback((certificateId: string) => {
    patchCertificate(certificateId, cert => (cert.status === 'revocation_pending' ? { ...cert, status: 'revoked', revocationStatus: 'confirmed' } : cert))
    log(certificateId, 'certificate.revoked', null)
  }, [log, patchCertificate])

  /** POST /issuer/certificates/:id/claim-invitation */
  const queueInvitation = useCallback((certificateId: string) => {
    setInvitations(list => (list.includes(certificateId) ? list : [...list, certificateId]))
    log(certificateId, 'claim.invitation_queued', { channel: 'email' })
  }, [log])

  /** POST /issuer/recipients */
  const addRecipient = useCallback((input: { recipientName: string; email: string | null; institutionReference: string | null }) => {
    const id = counters.current.recipient++
    setRecipients(list => [{ id, ...input, emailVerifiedAt: null, createdAt: now() }, ...list])
    log('—', 'recipient.created', { recipientId: id })
  }, [log])

  /** POST /issuer/recipients/:id/verify-contact */
  const attestRecipient = useCallback((recipientId: number, evidence: string) => {
    setRecipients(list => list.map(r => (r.id === recipientId ? { ...r, emailVerifiedAt: now() } : r)))
    log('—', 'recipient.contact_verified', { recipientId, evidence })
  }, [log])

  const createBulkJob = useCallback(() => {
    const id = counters.current.job++
    setBulkJobs(list => [{ id, createdAt: now(), status: 'processing' }, ...list])
    return id
  }, [])

  const finishBulkJob = useCallback((jobId: number, status: BulkJob['status']) => {
    setBulkJobs(list => list.map(job => (job.id === jobId ? { ...job, status } : job)))
  }, [])

  /** POST /issuer/bulk-imports/:id/attest-and-invite */
  const attestBulkJob = useCallback((jobId: number, evidence: string): BulkAttestationResult => {
    const inJob = certificates.filter(c => c.bulkJobId === jobId)
    const result: BulkAttestationResult = { attestedRecipients: 0, queuedInvitations: 0, alreadyClaimed: 0, invitationAlreadyHandled: 0, skippedWithoutEmail: 0, skippedNotIssued: 0 }
    const toAttest = new Set<number>()
    const toInvite: string[] = []
    const claimed = new Set(claims.filter(c => c.status === 'claimed').map(c => c.certificateId))
    for (const cert of inJob) {
      const recipient = recipients.find(r => r.id === cert.recipientId)
      if (cert.status !== 'issued') { result.skippedNotIssued += 1; continue }
      if (!recipient?.email) { result.skippedWithoutEmail += 1; continue }
      if (!recipient.emailVerifiedAt && !toAttest.has(recipient.id)) { toAttest.add(recipient.id); result.attestedRecipients += 1 }
      if (claimed.has(cert.certificateId)) result.alreadyClaimed += 1
      else if (invitations.includes(cert.certificateId)) result.invitationAlreadyHandled += 1
      else { toInvite.push(cert.certificateId); result.queuedInvitations += 1 }
    }
    setRecipients(list => list.map(r => (toAttest.has(r.id) ? { ...r, emailVerifiedAt: now() } : r)))
    setInvitations(list => [...list, ...toInvite])
    log('—', 'claim.invitation_queued', { jobId, invitations: toInvite.length, evidence })
    return result
  }, [certificates, claims, invitations, log, recipients])

  /** POST /issuer/claims/:id/decision */
  const decideClaim = useCallback((claimId: number, decision: 'approve' | 'reject', reason: string) => {
    const certificateId = claims.find(c => c.id === claimId)?.certificateId ?? '—'
    setClaims(list => list.map(c => (c.id === claimId
      ? { ...c, status: decision === 'approve' ? 'claimed' : 'rejected', decisionReason: reason }
      : c)))
    log(certificateId, decision === 'approve' ? 'claim.completed' : 'claim.rejected', { claimId, reason })
  }, [claims, log])

  const setIssueStatus = useCallback((issueId: string, status: IssueStatus) => {
    setIssues(list => list.map(issue => (issue.id === issueId ? { ...issue, status } : issue)))
  }, [])

  /** POST /templates */
  const createTemplate = useCallback((input: Omit<CertificateTemplate, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'fields'>) => {
    const id = counters.current.template++
    setTemplates(list => [{ ...input, id, status: 'draft', fields: [], createdAt: now(), updatedAt: now() }, ...list])
    return id
  }, [])

  /** PUT /templates/:id */
  const saveTemplate = useCallback((template: CertificateTemplate) => {
    setTemplates(list => list.map(t => (t.id === template.id ? { ...template, updatedAt: now() } : t)))
  }, [])

  const duplicateTemplate = useCallback((templateId: number) => {
    const id = counters.current.template++
    setTemplates(list => {
      const source = list.find(t => t.id === templateId)
      if (!source) return list
      return [{ ...source, id, templateName: `${source.templateName} (copy)`, status: 'draft', createdAt: now(), updatedAt: now(), fields: source.fields.map(f => ({ ...f })) }, ...list]
    })
  }, [])

  const deleteTemplate = useCallback((templateId: number) => {
    setTemplates(list => list.filter(t => t.id !== templateId))
  }, [])

  const setTemplateStatus = useCallback((templateId: number, status: CertificateTemplate['status']) => {
    setTemplates(list => list.map(t => (t.id === templateId ? { ...t, status, updatedAt: now() } : t)))
  }, [])

  /** PATCH /settings/profile and avatar upload/remove. */
  const saveSettings = useCallback((next: Partial<IssuerSettings>) => {
    setSettings(current => ({ ...current, ...next }))
  }, [])

  const stats = useMemo<IssuerCertificateStats>(() => {
    const month = new Date().toISOString().slice(0, 7)
    return {
      total: certificates.length,
      issued: certificates.filter(c => c.status === 'issued').length,
      pendingRegistration: certificates.filter(c => c.status === 'pending_registration').length,
      failedRegistration: certificates.filter(c => c.status === 'registration_failed').length,
      revoked: certificates.filter(c => c.status === 'revoked').length,
      issuedThisMonth: certificates.filter(c => c.status === 'issued' && (c.issuedAt ?? '').startsWith(month)).length,
    }
  }, [certificates])

  const value = useMemo<IssuerStore>(() => ({
    certificates, stats, recipients, bulkJobs, claims, issues, templates, auditLogs, settings, invitations,
    issueCertificate, retryRegistration, retryAllFailed, revokeCertificate, retryRevocation, queueInvitation,
    addRecipient, attestRecipient, createBulkJob, finishBulkJob, attestBulkJob,
    decideClaim, setIssueStatus,
    createTemplate, saveTemplate, duplicateTemplate, deleteTemplate, setTemplateStatus,
    saveSettings,
  }), [
    certificates, stats, recipients, bulkJobs, claims, issues, templates, auditLogs, settings, invitations,
    issueCertificate, retryRegistration, retryAllFailed, revokeCertificate, retryRevocation, queueInvitation,
    addRecipient, attestRecipient, createBulkJob, finishBulkJob, attestBulkJob,
    decideClaim, setIssueStatus,
    createTemplate, saveTemplate, duplicateTemplate, deleteTemplate, setTemplateStatus,
    saveSettings,
  ])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useIssuerStore() {
  const value = useContext(Ctx)
  if (!value) throw new Error('useIssuerStore must be used inside <IssuerStoreProvider>.')
  return value
}

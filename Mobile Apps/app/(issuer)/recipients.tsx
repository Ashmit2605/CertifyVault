import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Modal, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, Checkbox, EmptyState, HolderScreen, StatusPill, TextField, type Tone } from '@/components/dashboard/ui'
import { AddRecipientDialog, CertificateDetailFields } from '@/components/issuer/dialogs'
import { DetailRow, Eyebrow, Pagination, SearchBar, SegmentedTabs, SummaryTile, TileGrid, issuerStyles as is } from '@/components/issuer/ui'
import PdfPreview from '@/components/holder/PdfPreview'
import {
  attestAndInviteBulkImport,
  createIssuerRecipientRecord,
  getIssuerClaimInvitationStatus,
  listIssuerRecipientCertificateGroups,
  listIssuerRecipients,
  queueIssuerClaimInvitation,
  verifyIssuerRecipientRecord,
  type ClaimInvitationDetails,
  type InvitationLifecycleStatus,
  type IssuerBulkCertificate,
  type IssuerCertificateRecipient,
  type IssuerRecipient,
} from '@/lib/api/issuerLifecycle'
import {
  downloadAndShareConsolidatedBatchPdf,
  downloadCertificatePdfForPreview,
  getBulkConsolidationStatus,
  getCertificate,
  listBulkImportHistory,
  retryBulkConsolidation,
  type BatchConsolidationSummary,
  type CertificateRecord,
} from '@/lib/api/certificates'
import { useApiToken } from '@/lib/api/useApiQuery'

type RecipientView = 'recipients' | 'individual' | 'bulk'
type Filter = 'all' | 'attested' | 'pending' | 'no-email'
type BulkGroup = { jobId: number; jobCreatedAt: string; jobStatus: string; certificates: IssuerBulkCertificate[] }
const PAGE_SIZE = 10

function matches(query: string, values: (string | null | undefined)[]) {
  return !query || values.some(value => value?.toLowerCase().includes(query))
}

function certificateSearchValues(certificate: IssuerCertificateRecipient) {
  return [
    certificate.title,
    certificate.certificateId,
    certificate.certificateNumber,
    certificate.recipientName,
    certificate.studentName,
    certificate.email,
    certificate.course,
    certificate.institutionReference,
  ]
}

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function invitationTone(status: InvitationLifecycleStatus): Tone {
  if (status === 'invitation_sent' || status === 'claimed') return 'green'
  if (status === 'pending') return 'amber'
  if (status === 'failed') return 'red'
  return 'gray'
}

function InvitationStatus({ status }: { status: InvitationLifecycleStatus }) {
  const labels: Record<InvitationLifecycleStatus, string> = {
    not_invited: 'Not invited',
    pending: 'Pending',
    invitation_sent: 'Invitation sent',
    claimed: 'Claimed',
    expired: 'Expired',
    failed: 'Failed',
    revoked: 'Revoked',
  }
  return <StatusPill label={labels[status]} tone={invitationTone(status)} />
}

function formatBulkAttestation(result: Awaited<ReturnType<typeof attestAndInviteBulkImport>>) {
  return `Attested ${result.attestedRecipients} recipient email(s); queued ${result.queuedInvitations} invitation(s). ` +
    `${result.invitationCounts.invited} delivered and valid, ${result.invitationCounts.pending} pending ` +
    `(${result.pendingByDeliveryStatus.queued} queued, ${result.pendingByDeliveryStatus.sending} sending, ${result.pendingByDeliveryStatus.retry} retrying), ` +
    `${result.invitationCounts.claimed} claimed, ${result.invitationCounts.expired} expired, ` +
    `${result.invitationCounts.failed} failed, ${result.invitationCounts.notInvited} not invited. ` +
    `${result.skippedWithoutEmail} missing email, ${result.skippedNotIssued} not yet issued.`
}

export default function Recipients() {
  const requireToken = useApiToken()
  const [view, setView] = useState<RecipientView>('recipients')
  const [recipients, setRecipients] = useState<IssuerRecipient[]>([])
  const [individualCertificates, setIndividualCertificates] = useState<IssuerCertificateRecipient[]>([])
  const [bulkCertificates, setBulkCertificates] = useState<IssuerBulkCertificate[]>([])
  const [batchConsolidations, setBatchConsolidations] = useState<Map<number, BatchConsolidationSummary>>(new Map())
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(1)
  const [individualQuery, setIndividualQuery] = useState('')
  const [bulkQuery, setBulkQuery] = useState('')
  const [groupQuery, setGroupQuery] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [attestingRecipient, setAttestingRecipient] = useState<IssuerRecipient | null>(null)
  const [attestationEvidence, setAttestationEvidence] = useState('')
  const [attestationConfirmed, setAttestationConfirmed] = useState(false)
  const [attestationBusy, setAttestationBusy] = useState(false)
  const [attestationError, setAttestationError] = useState('')
  const [attestingBulkJob, setAttestingBulkJob] = useState<number | null>(null)
  const [bulkEvidence, setBulkEvidence] = useState('')
  const [bulkConfirmed, setBulkConfirmed] = useState(false)
  const [bulkBusyJob, setBulkBusyJob] = useState<number | null>(null)
  const [viewingBulkGroup, setViewingBulkGroup] = useState<BulkGroup | null>(null)
  const [viewingCertificate, setViewingCertificate] = useState<IssuerCertificateRecipient | null>(null)
  const [certificateDetails, setCertificateDetails] = useState<CertificateRecord | null>(null)
  const [invitationDetails, setInvitationDetails] = useState<ClaimInvitationDetails | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsError, setDetailsError] = useState('')
  const [invitationActionError, setInvitationActionError] = useState('')
  const [previewUri, setPreviewUri] = useState<string | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [invitingCertificate, setInvitingCertificate] = useState<string | null>(null)
  const [resendConfirmation, setResendConfirmation] = useState<IssuerCertificateRecipient | null>(null)
  const [consolidationBusyJob, setConsolidationBusyJob] = useState<number | null>(null)
  const [previewPageCount, setPreviewPageCount] = useState(0)
  const [previewPage, setPreviewPage] = useState(1)

  const loadRecipients = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const token = await requireToken()
      const [items, groups, history] = await Promise.all([
        listIssuerRecipients(token),
        listIssuerRecipientCertificateGroups(token),
        listBulkImportHistory(token, 100),
      ])
      setRecipients(items)
      setIndividualCertificates(groups.individualCertificates)
      setBulkCertificates(groups.bulkCertificates)
      setBatchConsolidations(new Map(history.map(item => [item.jobId, item])))
      const currentCertificates = [...groups.individualCertificates, ...groups.bulkCertificates]
      setViewingCertificate(current => current
        ? currentCertificates.find(item => item.certificateId === current.certificateId) ?? current
        : null)
      setViewingBulkGroup(current => current
        ? {
            ...current,
            certificates: groups.bulkCertificates.filter(item => item.jobId === current.jobId && item.status === 'issued'),
          }
        : null)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Recipient records could not be loaded.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [requireToken])

  useFocusEffect(useCallback(() => {
    void loadRecipients()
  }, [loadRecipients]))

  const hasPendingConsolidations = useMemo(
    () => [...batchConsolidations.values()].some(batch =>
      batch.batchStatus === 'completed' &&
      (batch.consolidationStatus === 'pending' || batch.consolidationStatus === 'processing'),
    ),
    [batchConsolidations],
  )

  useEffect(() => {
    if (!hasPendingConsolidations || view !== 'bulk') return
    const timer = setInterval(() => {
      void (async () => {
        try {
          const token = await requireToken()
          const pending = [...batchConsolidations.values()].filter(batch =>
            batch.batchStatus === 'completed' &&
            (batch.consolidationStatus === 'pending' || batch.consolidationStatus === 'processing'),
          )
          const statuses = await Promise.all(pending.map(batch => getBulkConsolidationStatus(token, batch.jobId)))
          setBatchConsolidations(current => {
            const next = new Map(current)
            for (const status of statuses) next.set(status.jobId, status)
            return next
          })
        } catch (statusError) {
          setError(statusError instanceof Error ? statusError.message : 'Batch PDF status could not be refreshed.')
        }
      })()
    }, 3000)
    return () => clearInterval(timer)
  }, [batchConsolidations, hasPendingConsolidations, requireToken, view])

  const filteredRecipients = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return recipients.filter(recipient =>
      matches(normalized, [recipient.recipientName, recipient.email, recipient.institutionReference]) &&
      (filter === 'all' ||
        (filter === 'attested' && !!recipient.emailVerifiedAt) ||
        (filter === 'pending' && !!recipient.email && !recipient.emailVerifiedAt) ||
        (filter === 'no-email' && !recipient.email)),
    )
  }, [filter, query, recipients])

  const individual = useMemo(
    () => individualCertificates.filter(certificate => certificate.status === 'issued'),
    [individualCertificates],
  )
  const filteredIndividual = useMemo(() => {
    const normalized = individualQuery.trim().toLowerCase()
    return individual.filter(certificate => matches(normalized, certificateSearchValues(certificate)))
  }, [individual, individualQuery])
  const groups = useMemo(() => {
    const grouped = new Map<number, BulkGroup>()
    for (const certificate of bulkCertificates) {
      if (certificate.status !== 'issued') continue
      const group = grouped.get(certificate.jobId)
      if (group) group.certificates.push(certificate)
      else grouped.set(certificate.jobId, {
        jobId: certificate.jobId,
        jobCreatedAt: certificate.jobCreatedAt,
        jobStatus: certificate.jobStatus,
        certificates: [certificate],
      })
    }
    return [...grouped.values()]
  }, [bulkCertificates])
  const filteredGroups = useMemo(() => {
    const normalized = bulkQuery.trim().toLowerCase()
    return groups.filter(group => matches(normalized, [
      String(group.jobId),
      group.jobCreatedAt,
      group.jobStatus,
      ...group.certificates.flatMap(certificateSearchValues),
    ]))
  }, [bulkQuery, groups])
  const groupCertificates = useMemo(() => {
    const normalized = groupQuery.trim().toLowerCase()
    return (viewingBulkGroup?.certificates ?? []).filter(certificate => matches(normalized, certificateSearchValues(certificate)))
  }, [groupQuery, viewingBulkGroup])

  const totalAttested = recipients.filter(recipient => recipient.emailVerifiedAt).length
  const pendingAttestation = recipients.filter(recipient => recipient.email && !recipient.emailVerifiedAt).length
  const missingEmail = recipients.filter(recipient => !recipient.email).length

  const refresh = async () => {
    setRefreshing(true)
    await loadRecipients(true)
  }

  const addRecipient = async (input: { recipientName: string; email: string | null; institutionReference: string | null }) => {
    await createIssuerRecipientRecord(await requireToken(), input)
    setShowAdd(false)
    setPage(1)
    setNotice('Recipient record created.')
    await loadRecipients(true)
  }

  const startAttestation = (recipient: IssuerRecipient) => {
    setAttestingRecipient(recipient)
    setAttestationEvidence('')
    setAttestationConfirmed(false)
    setAttestationError('')
  }

  const startCertificateAttestation = (certificate: IssuerCertificateRecipient) => {
    if (!certificate.recipientId || !certificate.email) return
    setViewingCertificate(null)
    setViewingBulkGroup(null)
    const recipient = recipients.find(item => item.id === certificate.recipientId) ?? {
      id: certificate.recipientId,
      recipientName: certificate.recipientName ?? certificate.studentName,
      email: certificate.email,
      institutionReference: certificate.institutionReference,
      emailVerifiedAt: null,
      createdAt: certificate.issuedAt ?? '',
    }
    startAttestation(recipient)
  }

  const submitAttestation = async () => {
    if (!attestingRecipient || !attestationConfirmed || attestationEvidence.trim().length < 10 || attestationBusy) return
    setAttestationBusy(true)
    setError('')
    setNotice('')
    setAttestationError('')
    try {
      await verifyIssuerRecipientRecord(await requireToken(), attestingRecipient.id, attestationEvidence.trim())
      setAttestingRecipient(null)
      setAttestationEvidence('')
      setAttestationConfirmed(false)
      setNotice('Recipient email attestation recorded.')
      await loadRecipients(true)
    } catch (attestationError) {
      const message = attestationError instanceof Error ? attestationError.message : 'Contact verification could not be recorded.'
      setAttestationError(message)
      setError(message)
    } finally {
      setAttestationBusy(false)
    }
  }

  const submitBulkAttestation = async (jobId: number) => {
    if (!bulkConfirmed || bulkEvidence.trim().length < 10 || bulkBusyJob !== null) return
    setBulkBusyJob(jobId)
    setError('')
    setNotice('')
    try {
      const result = await attestAndInviteBulkImport(await requireToken(), jobId, bulkEvidence.trim())
      setBulkEvidence('')
      setBulkConfirmed(false)
      setAttestingBulkJob(null)
      setNotice(formatBulkAttestation(result))
      await loadRecipients(true)
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : 'The bulk attestation could not be completed.')
    } finally {
      setBulkBusyJob(null)
    }
  }

  const loadCertificateDetails = async (certificate: IssuerCertificateRecipient) => {
    setDetailsLoading(true)
    setDetailsError('')
    setInvitationActionError('')
    setCertificateDetails(null)
    setInvitationDetails(null)
    try {
      const token = await requireToken()
      const [details, invitation] = await Promise.all([
        getCertificate(token, certificate.certificateId),
        getIssuerClaimInvitationStatus(token, certificate.certificateId),
      ])
      setCertificateDetails(details)
      setInvitationDetails(invitation)
    } catch (loadError) {
      setDetailsError(loadError instanceof Error ? loadError.message : 'Certificate details could not be loaded.')
    } finally {
      setDetailsLoading(false)
    }
  }

  const openCertificate = (certificate: IssuerCertificateRecipient) => {
    setViewingBulkGroup(null)
    setViewingCertificate(certificate)
    void loadCertificateDetails(certificate)
  }

  const closeCertificate = () => {
    setViewingCertificate(null)
    setCertificateDetails(null)
    setInvitationDetails(null)
    setDetailsError('')
  }

  const sendInvitation = async (certificate: IssuerCertificateRecipient, intent: 'send' | 'resend') => {
    if (!certificate.email || !certificate.recipientId || !certificate.emailVerifiedAt || invitingCertificate) return
    setInvitingCertificate(certificate.certificateId)
    setError('')
    setNotice('')
    setInvitationActionError('')
    try {
      const result = await queueIssuerClaimInvitation(await requireToken(), certificate.certificateId, intent)
      setNotice(result.outcome === 'already_pending'
        ? `An invitation for ${certificate.email} is already pending.`
        : `${intent === 'resend' ? 'New claim invitation' : 'Claim invitation'} queued for ${certificate.email}.`)
      setResendConfirmation(null)
      await loadRecipients(true)
      if (viewingCertificate?.certificateId === certificate.certificateId) {
        await loadCertificateDetails(certificate)
      }
    } catch (inviteError) {
      const message = inviteError instanceof Error ? inviteError.message : 'The claim invitation could not be queued.'
      setInvitationActionError(message)
      setError(message)
    } finally {
      setInvitingCertificate(null)
    }
  }

  const previewCertificate = async () => {
    if (!viewingCertificate || viewingCertificate.status !== 'issued') return
    setPreviewBusy(true)
    setPreviewError('')
    try {
      setPreviewUri(await downloadCertificatePdfForPreview(await requireToken(), viewingCertificate.certificateId))
      setPreviewPage(1)
      setPreviewPageCount(0)
    } catch (previewError) {
      setPreviewError(previewError instanceof Error ? previewError.message : 'The certificate PDF could not be opened.')
    } finally {
      setPreviewBusy(false)
    }
  }

  const closePreview = () => setPreviewUri(null)

  const runConsolidationAction = async (
    batch: BatchConsolidationSummary,
    action: (token: string) => Promise<void>,
  ) => {
    setConsolidationBusyJob(batch.jobId)
    setError('')
    try {
      await action(await requireToken())
      await loadRecipients(true)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'The consolidated PDF action could not be completed.')
    } finally {
      setConsolidationBusyJob(null)
    }
  }

  const invitationAction = (certificate: IssuerCertificateRecipient) => {
    if (!certificate.email || !certificate.recipientId || !certificate.emailVerifiedAt) return null
    if (certificate.invitation.status === 'not_invited' && certificate.status === 'issued') {
      return (
        <Button small icon="send-outline" label={invitingCertificate === certificate.certificateId ? 'Queueing…' : 'Send invitation'}
          loading={invitingCertificate === certificate.certificateId} disabled={invitingCertificate !== null}
          onPress={() => void sendInvitation(certificate, 'send')} />
      )
    }
    if (certificate.invitation.status === 'invitation_sent') {
      return (
        <Button small variant="outline" icon="refresh" label="Resend invitation" disabled={invitingCertificate !== null}
          onPress={() => setResendConfirmation(certificate)} />
      )
    }
    if (['expired', 'failed', 'revoked'].includes(certificate.invitation.status)) {
      return (
        <Button small variant="outline" icon="send-outline" label={invitingCertificate === certificate.certificateId ? 'Queueing…' : 'Send new invitation'}
          loading={invitingCertificate === certificate.certificateId} disabled={invitingCertificate !== null}
          onPress={() => void sendInvitation(certificate, 'resend')} />
      )
    }
    return null
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <View>
          <Eyebrow>Issuer workspace</Eyebrow>
          <Text style={s.pageTitle}>Recipient records</Text>
          <Text style={s.pageSubtitle}>Manage recipient details and attest email addresses against your institution’s records.</Text>
        </View>
        <SegmentedTabs<RecipientView>
          options={[{ value: 'recipients', label: 'Recipients' }, { value: 'individual', label: 'Individual attestation' }, { value: 'bulk', label: 'Bulk attestation' }]}
          value={view}
          onChange={next => { setView(next); setNotice('') }}
        />
        {view === 'recipients' ? <Button label="Add recipient" icon="add" style={{ alignSelf: 'flex-start' }} onPress={() => setShowAdd(true)} /> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{error}</Banner>
            <Button small variant="outline" label="Retry loading recipient data" onPress={() => void loadRecipients()} />
          </View>
        ) : null}

        {view === 'recipients' ? (
          <>
            <TileGrid>
              <SummaryTile icon="people-outline" label="Total recipients" value={recipients.length} tone="blue" />
              <SummaryTile icon="shield-checkmark-outline" label="Email attested" value={totalAttested} tone="green" />
              <SummaryTile icon="alert-circle-outline" label="Awaiting attestation" value={pendingAttestation} tone="amber" />
              <SummaryTile icon="mail-outline" label="Missing email" value={missingEmail} tone="slate" />
            </TileGrid>
            <Card style={{ gap: 12 }}>
              <Text style={is.cardTitle}>Recipients</Text>
              <Text style={is.cardDesc}>Search and review recipient email attestation status.</Text>
              <SearchBar value={query} onChangeText={value => { setQuery(value); setPage(1) }} placeholder="Search name, email or reference" />
              <SelectField<Filter>
                value={filter}
                onChange={value => { setFilter(value); setPage(1) }}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'attested', label: 'Attested' },
                  { value: 'pending', label: 'Awaiting attestation' },
                  { value: 'no-email', label: 'Missing email' },
                ]}
              />
            </Card>
            {loading && recipients.length === 0 ? <ActivityIndicator color={H.brand} /> : null}
            {!loading && filteredRecipients.length === 0 ? (
              <EmptyState>{recipients.length ? 'No matching recipients. Try another search or status filter.' : 'No recipient records yet. Add a recipient to start managing email attestations.'}</EmptyState>
            ) : null}
            {filteredRecipients.length > 0 ? (
              <View style={is.listCard}>
                {filteredRecipients.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((recipient, index) => (
                  <View key={recipient.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <Text style={s.serial}>{String((page - 1) * PAGE_SIZE + index + 1).padStart(2, '0')}</Text>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={is.rowTitle}>{recipient.recipientName}</Text>
                        {recipient.institutionReference ? <Text style={is.rowMeta}>Ref: {recipient.institutionReference}</Text> : null}
                        <Text style={is.rowSub}>{recipient.email ?? 'No email added'}</Text>
                        <RecipientStatus recipient={recipient} />
                        {recipient.email && !recipient.emailVerifiedAt ? (
                          <Button small variant="outline" icon="shield-checkmark-outline" label="Attest this email" style={{ alignSelf: 'flex-start', marginTop: 4 }}
                            onPress={() => startAttestation(recipient)} />
                        ) : !recipient.email ? <Text style={is.rowMeta}>Add an email first</Text> : null}
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
            <Pagination page={page} pageSize={PAGE_SIZE} total={filteredRecipients.length} noun="recipients" onChange={setPage} />
          </>
        ) : null}

        {view === 'individual' ? (
          <>
            <View>
              <Text style={s.sectionTitle}>Individual certificate attestation</Text>
              <Text style={is.cardDesc}>Review individually issued certificates and attest recipient email addresses.</Text>
            </View>
            <Card style={{ gap: 10 }}>
              <Text style={is.cardTitle}>Issued individually</Text>
              <Text style={is.cardDesc}>{filteredIndividual.length} of {individual.length} certificate{individual.length === 1 ? '' : 's'}</Text>
              <SearchBar value={individualQuery} onChangeText={setIndividualQuery} placeholder="Search certificates or recipients" />
            </Card>
            {loading && individual.length === 0 ? <ActivityIndicator color={H.brand} /> : null}
            {!loading && individual.length === 0 ? <EmptyState>No individually issued certificates yet.</EmptyState>
              : !loading && filteredIndividual.length === 0 ? <EmptyState>No individual certificates match your search.</EmptyState>
                : (
                  <View style={is.listCard}>
                    {filteredIndividual.map((certificate, index) => (
                      <View key={certificate.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                        <Text style={is.rowTitle}>{certificate.title}</Text>
                        <Text style={is.rowSub}>{certificate.recipientName ?? certificate.studentName}{certificate.email ? ` · ${certificate.email}` : ' · No recipient email'}</Text>
                        <Text style={is.rowMeta}>{certificate.certificateId} · {certificate.status.replaceAll('_', ' ')}{certificate.emailVerifiedAt ? ' · Email attested' : ''}</Text>
                        <View style={s.invitationRow}>
                          <Text style={is.rowMeta}>Invitation</Text>
                          <InvitationStatus status={certificate.invitation.status} />
                          {certificate.invitation.resendCount > 0 ? <Text style={is.rowMeta}>{certificate.invitation.resendCount} resend(s)</Text> : null}
                        </View>
                        <View style={is.actions}>
                          <Button small variant="outline" icon="eye-outline" label="View certificate" onPress={() => openCertificate(certificate)} />
                          {certificate.email && certificate.recipientId && !certificate.emailVerifiedAt ? (
                            <Button small variant="outline" icon="shield-checkmark-outline" label="Attest email" onPress={() => startCertificateAttestation(certificate)} />
                          ) : null}
                          {invitationAction(certificate)}
                        </View>
                      </View>
                    ))}
                  </View>
                )}
          </>
        ) : null}

        {view === 'bulk' ? (
          <>
            <View>
              <Text style={s.sectionTitle}>Bulk certificate attestation</Text>
              <Text style={is.cardDesc}>Review bulk-issued certificates by import and attest recipient email addresses for each group.</Text>
            </View>
            <Card style={{ gap: 10 }}>
              <Text style={is.cardTitle}>Bulk imports</Text>
              <Text style={is.cardDesc}>Only successfully issued certificates are shown; each upload stays separate.</Text>
              <SearchBar value={bulkQuery} onChangeText={setBulkQuery} placeholder="Search imports or certificates" />
            </Card>
            {loading && groups.length === 0 ? <ActivityIndicator color={H.brand} /> : null}
            {!loading && groups.length === 0 ? <EmptyState>No bulk-imported certificates yet.</EmptyState>
              : !loading && filteredGroups.length === 0 ? <EmptyState>No bulk imports match your search.</EmptyState>
                : filteredGroups.map(group => {
                  const consolidation = batchConsolidations.get(group.jobId)
                  const counts = group.certificates.reduce((result, certificate) => {
                    result[certificate.invitation.status] += 1
                    return result
                  }, {
                    not_invited: 0, pending: 0, invitation_sent: 0, claimed: 0, expired: 0, failed: 0, revoked: 0,
                  } as Record<InvitationLifecycleStatus, number>)
                  return (
                    <Card key={group.jobId} style={{ gap: 10 }}>
                      <Text style={is.rowTitle}>Import #{group.jobId}</Text>
                      <Text style={is.rowSub}>{formatDate(group.jobCreatedAt)} · {group.certificates.length} successful certificate{group.certificates.length === 1 ? '' : 's'} · {group.jobStatus.replaceAll('_', ' ')}</Text>
                      {consolidation ? (
                        <View style={{ gap: 6 }}>
                          <Text style={is.rowMeta}>Consolidated PDF: {consolidation.consolidationStatus}</Text>
                          {consolidation.filename ? <Text style={is.rowMeta}>{consolidation.filename}{consolidation.pageCount ? ` · ${consolidation.pageCount} pages` : ''}</Text> : null}
                          {consolidation.error ? <Text style={[is.rowMeta, { color: H.red }]}>{consolidation.error}</Text> : null}
                        </View>
                      ) : null}
                      <Text style={is.rowMeta}>
                        Invitations: {counts.invitation_sent} delivered · {counts.pending} pending · {counts.claimed} claimed · {counts.expired} expired · {counts.failed} failed · {counts.not_invited} not invited · {counts.revoked} revoked
                      </Text>
                      <View style={is.actions}>
                        <Button small variant="outline" icon="eye-outline" label="View certificates" onPress={() => { setGroupQuery(''); setViewingBulkGroup(group) }} />
                        {consolidation?.canDownload ? (
                          <Button small icon="download-outline" label="Download consolidated PDF" loading={consolidationBusyJob === group.jobId}
                            disabled={consolidationBusyJob !== null || bulkBusyJob !== null} onPress={() => void runConsolidationAction(
                              consolidation,
                              token => downloadAndShareConsolidatedBatchPdf(token, consolidation).then(() => undefined),
                            )} />
                        ) : null}
                        {consolidation?.canRetry ? (
                          <Button small variant="outline" label="Retry PDF merge" loading={consolidationBusyJob === group.jobId}
                            disabled={consolidationBusyJob !== null || bulkBusyJob !== null} onPress={() => void runConsolidationAction(
                              consolidation,
                              async token => { await retryBulkConsolidation(token, group.jobId) },
                            )} />
                        ) : null}
                      </View>
                      {attestingBulkJob === group.jobId ? (
                        <View style={s.attestBox}>
                          <Text style={is.rowSub}>This attests email addresses for issued certificates in this import and queues a claim invitation for each eligible, unclaimed certificate. Missing-email or not-yet-issued rows are skipped.</Text>
                          <TextField label="Verification evidence" multiline maxLength={1000} value={bulkEvidence} onChangeText={setBulkEvidence}
                            placeholder="Describe the institution-held records used to confirm the emails in this import." />
                          <Checkbox checked={bulkConfirmed} onChange={setBulkConfirmed}
                            label="I verified the eligible recipient email addresses in this import against institution-held records and authorize claim invitations to those addresses." />
                          <View style={is.actions}>
                            <Button small icon="send-outline" loading={bulkBusyJob === group.jobId}
                              disabled={!bulkConfirmed || bulkEvidence.trim().length < 10 || bulkBusyJob !== null}
                              label={bulkBusyJob === group.jobId ? 'Processing…' : 'Attest emails and queue invitations'}
                              onPress={() => void submitBulkAttestation(group.jobId)} />
                            <Button small variant="outline" label="Cancel" disabled={bulkBusyJob !== null}
                              onPress={() => { setAttestingBulkJob(null); setBulkEvidence(''); setBulkConfirmed(false) }} />
                          </View>
                        </View>
                      ) : (
                        <Button small variant="outline" icon="shield-checkmark-outline" label="Attest emails and invite this group"
                          style={{ alignSelf: 'flex-start' }} disabled={bulkBusyJob !== null}
                          onPress={() => { setAttestingBulkJob(group.jobId); setBulkEvidence(''); setBulkConfirmed(false) }} />
                      )}
                    </Card>
                  )
                })}
          </>
        ) : null}
      </HolderScreen>

      <AddRecipientDialog
        visible={showAdd}
        title="Add recipient"
        subtitle="Enter the recipient details to create a record."
        onClose={() => setShowAdd(false)}
        onAdd={addRecipient}
      />

      <Dialog
        visible={!!attestingRecipient}
        onClose={() => {
          if (attestationBusy) return
          setAttestingRecipient(null)
          setAttestationEvidence('')
          setAttestationConfirmed(false)
        }}
        title="Attest recipient email"
        subtitle="Confirm the address using institution-held records."
      >
        <View style={is.softBox}>
          <Text style={is.rowTitle}>{attestingRecipient?.recipientName}</Text>
          <Text style={is.rowSub}>{attestingRecipient?.email}</Text>
        </View>
        <TextField label="Verification evidence" multiline maxLength={1000} value={attestationEvidence}
          onChangeText={setAttestationEvidence} placeholder="Describe the institution-held source used to confirm this email." />
        <Checkbox checked={attestationConfirmed} onChange={setAttestationConfirmed}
          label="I verified this recipient’s email against institution-held records." />
        {attestationError ? <Banner tone="error">{attestationError}</Banner> : null}
        <Button label={attestationBusy ? 'Recording…' : 'Attest this email'} loading={attestationBusy}
          disabled={!attestationConfirmed || attestationEvidence.trim().length < 10 || attestationBusy}
          onPress={() => void submitAttestation()} />
      </Dialog>

      <Dialog
        visible={!!viewingCertificate}
        onClose={closeCertificate}
        title={viewingCertificate?.title ?? ''}
        subtitle={viewingCertificate?.certificateId}
      >
        {detailsLoading ? <ActivityIndicator color={H.brand} /> : null}
        {detailsError ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{detailsError}</Banner>
            {viewingCertificate ? <Button small variant="outline" label="Retry loading certificate details" onPress={() => void loadCertificateDetails(viewingCertificate)} /> : null}
          </View>
        ) : null}
        {invitationActionError ? <Banner tone="error">{invitationActionError}</Banner> : null}
        {certificateDetails ? <CertificateDetailFields cert={certificateDetails} /> : null}
        {viewingCertificate ? (
          <>
            <DetailRow label="Recipient" value={viewingCertificate.recipientName ?? viewingCertificate.studentName} />
            <DetailRow label="Email" value={viewingCertificate.email ?? 'Not provided'} />
            <DetailRow label="Email attestation" value={viewingCertificate.emailVerifiedAt ? 'Attested' : viewingCertificate.email ? 'Awaiting attestation' : 'Email not provided'} />
            <DetailRow label="Institution reference" value={viewingCertificate.institutionReference ?? 'Not provided'} />
            <DetailRow label="Invitation status" value={invitationDetails?.status ?? viewingCertificate.invitation.status} />
            <DetailRow label="Claim status" value={invitationDetails?.claimStatus ?? '—'} />
            <DetailRow label="Claim method" value={invitationDetails?.claimMethod ?? '—'} />
            <DetailRow label="Claimed at" value={formatDate(invitationDetails?.claimedAt ?? null)} />
            <DetailRow label="Latest delivery status" value={invitationDetails?.deliveryStatus ?? '—'} />
            <DetailRow label="First invitation" value={formatDate(invitationDetails?.firstInvitationAt ?? viewingCertificate.invitation.firstInvitationAt)} />
            <DetailRow label="Resend count" value={String(invitationDetails?.resendCount ?? viewingCertificate.invitation.resendCount)} />
            <DetailRow label="Latest successful delivery" value={formatDate(invitationDetails?.lastSentAt ?? viewingCertificate.invitation.lastSentAt)} />
            <DetailRow label="Invitation expires" value={formatDate(invitationDetails?.expiresAt ?? viewingCertificate.invitation.expiresAt)} />
            <DetailRow label="Latest delivery attempt" value={invitationDetails?.latestDelivery
              ? `${invitationDetails.latestDelivery.status} · ${invitationDetails.latestDelivery.attempts} attempt(s) · ${formatDate(invitationDetails.latestDelivery.latestAttemptAt)}`
              : 'No delivery attempts'} />
            <View style={s.history}>
              <Text style={is.cardTitle}>Invitation history</Text>
              {detailsLoading ? <ActivityIndicator color={H.brand} /> : detailsError ? (
                <Button small variant="outline" label="Retry invitation history" onPress={() => void loadCertificateDetails(viewingCertificate)} />
              ) : invitationDetails?.history.length ? invitationDetails.history.map(event => (
                <View key={`${event.id}-${event.action}`} style={s.historyRow}>
                  <Text style={is.rowMeta}>
                    {event.action}{event.deliveryStatus ? ` · ${event.deliveryStatus}` : ''}{event.attempts !== null ? ` · ${event.attempts} attempt(s)` : ''}
                  </Text>
                  <Text style={is.rowMeta}>{formatDate(event.at)}</Text>
                </View>
              )) : <Text style={is.rowMeta}>No invitation history yet.</Text>}
            </View>
            <View style={is.actions}>
              {viewingCertificate.status === 'issued' ? (
                <Button label={previewBusy ? 'Loading certificate…' : 'Preview certificate PDF'} icon="eye-outline"
                  loading={previewBusy} disabled={previewBusy} onPress={() => void previewCertificate()} />
              ) : null}
              {invitationAction(viewingCertificate)}
              {viewingCertificate.email && viewingCertificate.recipientId && !viewingCertificate.emailVerifiedAt ? (
                <Button small variant="outline" icon="shield-checkmark-outline" label="Attest email"
                  onPress={() => startCertificateAttestation(viewingCertificate)} />
              ) : null}
            </View>
            {previewError ? <Banner tone="error">{previewError}</Banner> : null}
          </>
        ) : null}
      </Dialog>

      <Dialog
        visible={!!resendConfirmation}
        onClose={() => { if (!invitingCertificate) setResendConfirmation(null) }}
        title="Resend claim invitation?"
        subtitle={resendConfirmation
          ? `A new one-time invitation will be sent to ${resendConfirmation.email}. Any unused link from the previous invitation will be revoked.`
          : undefined}
      >
        <View style={is.actions}>
          <Button variant="outline" label="Cancel" disabled={invitingCertificate !== null} onPress={() => setResendConfirmation(null)} />
          {resendConfirmation ? (
            <Button label={invitingCertificate === resendConfirmation.certificateId ? 'Queueing…' : 'Resend invitation'}
              loading={invitingCertificate === resendConfirmation.certificateId} disabled={invitingCertificate !== null}
              onPress={() => void sendInvitation(resendConfirmation, 'resend')} />
          ) : null}
        </View>
        {invitationActionError ? <Banner tone="error">{invitationActionError}</Banner> : null}
      </Dialog>

      <Dialog
        visible={!!viewingBulkGroup}
        onClose={() => setViewingBulkGroup(null)}
        title={`Certificates from import #${viewingBulkGroup?.jobId ?? ''}`}
      >
        <SearchBar value={groupQuery} onChangeText={setGroupQuery} placeholder="Search recipient or certificate" />
        {groupCertificates.length === 0 ? <Text style={is.rowSub}>No certificates in this import match your search.</Text> : groupCertificates.map(certificate => (
          <View key={certificate.id} style={s.groupRow}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={is.rowTitle}>{certificate.recipientName ?? certificate.studentName}</Text>
              <Text style={is.rowMeta}>{certificate.email ?? 'No email'}{certificate.email ? (certificate.emailVerifiedAt ? ' · Attested' : ' · Pending') : ''}</Text>
              <Text style={is.rowMeta}>{certificate.title} · {certificate.certificateId} · {certificate.status.replaceAll('_', ' ')}</Text>
              <View style={s.invitationRow}><Text style={is.rowMeta}>Invitation</Text><InvitationStatus status={certificate.invitation.status} /></View>
              <View style={is.actions}>
                {invitationAction(certificate)}
                {certificate.email && certificate.recipientId && !certificate.emailVerifiedAt ? (
                  <Button small variant="outline" label="Attest email" onPress={() => startCertificateAttestation(certificate)} />
                ) : null}
                <Button small variant="outline" icon="eye-outline" label="View" onPress={() => openCertificate(certificate)} />
              </View>
            </View>
          </View>
        ))}
      </Dialog>

      <Modal visible={!!previewUri} animationType="fade" onRequestClose={closePreview} statusBarTranslucent navigationBarTranslucent>
        <View style={s.previewScreen}>
          <View style={s.previewHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.previewTitle} numberOfLines={1}>{viewingCertificate?.title ?? 'Certificate PDF'}</Text>
              <Text style={s.previewSubtitle}>{previewPageCount > 0 ? `${previewPage}/${previewPageCount}` : viewingCertificate?.certificateId}</Text>
            </View>
            <Button small variant="outline" label="Close" onPress={closePreview} />
          </View>
          {previewUri ? (
            <PdfPreview
              uri={previewUri}
              scale={1}
              onLoadComplete={pages => { setPreviewPageCount(pages); setPreviewPage(1) }}
              onPageChanged={setPreviewPage}
              onError={message => setPreviewError(message || 'The certificate PDF could not be rendered.')}
            />
          ) : null}
          {previewError ? <Banner tone="error">{previewError}</Banner> : null}
        </View>
      </Modal>
    </View>
  )
}

function RecipientStatus({ recipient }: { recipient: IssuerRecipient }) {
  if (!recipient.email) return <StatusPill label="Email needed" tone="gray" />
  return recipient.emailVerifiedAt
    ? <StatusPill label="Attested" tone="green" icon="checkmark-circle" />
    : <StatusPill label="Pending" tone="amber" icon="alert-circle" />
}

const s = StyleSheet.create({
  pageTitle: { fontSize: 24, fontWeight: '700', color: H.navy },
  pageSubtitle: { marginTop: 4, fontSize: 13, color: H.muted, lineHeight: 18 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: H.navy },
  serial: { width: 24, fontSize: 13, color: H.muted3, fontVariant: ['tabular-nums'] },
  attestBox: { backgroundColor: H.softBlue, borderRadius: 12, padding: 12, gap: 12 },
  invitationRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  history: { gap: 8, borderTopWidth: 1, borderTopColor: H.divider, paddingTop: 12, marginTop: 4 },
  historyRow: { gap: 2, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: H.divider },
  groupRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: H.divider },
  previewScreen: { flex: 1, backgroundColor: '#24262B' },
  previewHeader: { minHeight: 68, paddingHorizontal: 16, paddingTop: 44, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF' },
  previewTitle: { fontSize: 16, fontWeight: '700', color: H.navy },
  previewSubtitle: { fontSize: 12, color: H.muted },
})

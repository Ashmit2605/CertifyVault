import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, Checkbox, EmptyState, HolderScreen, PageTitle, StatusPill, TextField } from '@/components/dashboard/ui'
import { DetailRow, Eyebrow, Pagination, SearchBar, SegmentedTabs, SummaryTile, TileGrid, issuerStyles as is, paginate } from '@/components/issuer/ui'
import { AddRecipientDialog } from '@/components/issuer/dialogs'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDateTime, type IssuerBulkCertificate, type IssuerCertificateRecipient, type IssuerRecipient } from '@/data/issuerMockData'

type View_ = 'recipients' | 'individual' | 'bulk'
type Filter = 'all' | 'attested' | 'pending' | 'no-email'
type BulkGroup = { jobId: number; jobCreatedAt: string; jobStatus: string; certificates: IssuerBulkCertificate[] }
const PAGE_SIZE = 10

const matches = (q: string, values: (string | null | undefined)[]) => !q || values.some(v => v?.toLowerCase().includes(q))
const certValues = (c: IssuerCertificateRecipient) => [c.title, c.certificateId, c.certificateNumber, c.recipientName, c.studentName, c.email, c.course, c.institutionReference]

/** Website IssuerRecipients: recipient records plus individual and bulk email attestation. */
export default function Recipients() {
  const { recipients, certificates, bulkJobs, invitations, addRecipient, attestRecipient, attestBulkJob, queueInvitation } = useIssuerStore()
  const [view, setView] = useState<View_>('recipients')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(1)
  const [individualQuery, setIndividualQuery] = useState('')
  const [bulkQuery, setBulkQuery] = useState('')
  const [groupQuery, setGroupQuery] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [attesting, setAttesting] = useState<IssuerRecipient | null>(null)
  const [viewingCert, setViewingCert] = useState<IssuerCertificateRecipient | null>(null)
  const [viewingGroup, setViewingGroup] = useState<BulkGroup | null>(null)
  const [attestingJob, setAttestingJob] = useState<number | null>(null)
  const [bulkEvidence, setBulkEvidence] = useState('')
  const [bulkConfirmed, setBulkConfirmed] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [notice, setNotice] = useState('')

  // Join certificates with their recipient record (website /issuer/recipient-certificates).
  const joined = useMemo(() => certificates.map(c => {
    const r = recipients.find(x => x.id === c.recipientId)
    const job = bulkJobs.find(j => j.id === c.bulkJobId)
    const base: IssuerCertificateRecipient = {
      id: c.id, certificateId: c.certificateId, certificateNumber: c.certificateNumber, studentName: c.studentName, title: c.title, course: c.course,
      status: c.status, issuedAt: c.issuedAt, recipientId: c.recipientId, recipientName: r?.recipientName ?? null, email: r?.email ?? null,
      emailVerifiedAt: r?.emailVerifiedAt ?? null, institutionReference: r?.institutionReference ?? null,
    }
    return job ? { ...base, jobId: job.id, jobCreatedAt: job.createdAt, jobStatus: job.status } : base
  }), [bulkJobs, certificates, recipients])

  const filteredRecipients = useMemo(() => {
    const q = query.trim().toLowerCase()
    return recipients.filter(r => matches(q, [r.recipientName, r.email, r.institutionReference]) && (
      filter === 'all' ||
      (filter === 'attested' && !!r.emailVerifiedAt) ||
      (filter === 'pending' && !!r.email && !r.emailVerifiedAt) ||
      (filter === 'no-email' && !r.email)))
  }, [filter, query, recipients])

  const individual = joined.filter(c => !('jobId' in c) && c.status === 'issued')
  const filteredIndividual = individual.filter(c => matches(individualQuery.trim().toLowerCase(), certValues(c)))
  const groups: BulkGroup[] = bulkJobs.map(job => ({
    jobId: job.id, jobCreatedAt: job.createdAt, jobStatus: job.status,
    certificates: joined.filter((c): c is IssuerBulkCertificate => 'jobId' in c && c.jobId === job.id && c.status === 'issued'),
  })).filter(g => g.certificates.length > 0)
  const filteredGroups = groups.filter(g => {
    const q = bulkQuery.trim().toLowerCase()
    return matches(q, [String(g.jobId), g.jobCreatedAt, g.jobStatus, ...g.certificates.flatMap(certValues)])
  })
  const groupCerts = (viewingGroup?.certificates ?? []).filter(c => matches(groupQuery.trim().toLowerCase(), certValues(c)))

  const totalAttested = recipients.filter(r => r.emailVerifiedAt).length
  const pending = recipients.filter(r => r.email && !r.emailVerifiedAt).length
  const missingEmail = recipients.filter(r => !r.email).length

  const submitBulk = (jobId: number) => {
    setBulkBusy(true)
    setTimeout(() => {
      const r = attestBulkJob(jobId, bulkEvidence.trim())
      setNotice(
        `Attested ${r.attestedRecipients} recipient email(s); queued ${r.queuedInvitations} invitation(s). ` +
        `${r.invitationAlreadyHandled} invitation(s) already queued or sent, ${r.alreadyClaimed} already claimed, ` +
        `${r.skippedWithoutEmail} missing email, ${r.skippedNotIssued} not yet issued.`)
      setBulkBusy(false)
      setAttestingJob(null)
      setBulkEvidence('')
      setBulkConfirmed(false)
    }, 900)
  }

  const attestFromCertificate = (c: IssuerCertificateRecipient) => {
    const r = recipients.find(x => x.id === c.recipientId)
    if (r) setAttesting(r)
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <View>
          <Eyebrow>Issuer workspace</Eyebrow>
          <PageTitle title="Recipient records" subtitle="Manage recipient details and attest email addresses against your institution’s records." />
        </View>
        <SegmentedTabs<View_>
          options={[{ value: 'recipients', label: 'Recipients' }, { value: 'individual', label: 'Individual attestation' }, { value: 'bulk', label: 'Bulk attestation' }]}
          value={view}
          onChange={v => { setView(v); setNotice('') }}
        />
        {view === 'recipients' ? <Button label="Add recipient" icon="add" style={{ alignSelf: 'flex-start' }} onPress={() => setShowAdd(true)} /> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}

        {view === 'recipients' ? (
          <>
            <TileGrid>
              <SummaryTile icon="people-outline" label="Total recipients" value={recipients.length} tone="blue" />
              <SummaryTile icon="shield-checkmark-outline" label="Email attested" value={totalAttested} tone="green" />
              <SummaryTile icon="alert-circle-outline" label="Awaiting attestation" value={pending} tone="amber" />
              <SummaryTile icon="mail-outline" label="Missing email" value={missingEmail} tone="slate" />
            </TileGrid>
            <Card style={{ gap: 12 }}>
              <View>
                <Text style={is.cardTitle}>Recipients</Text>
                <Text style={is.cardDesc}>Search and review recipient email attestation status.</Text>
              </View>
              <SearchBar value={query} onChangeText={v => { setQuery(v); setPage(1) }} placeholder="Search name, email or reference" />
              <SelectField<Filter>
                value={filter}
                onChange={v => { setFilter(v); setPage(1) }}
                options={[{ value: 'all', label: 'All statuses' }, { value: 'attested', label: 'Attested' }, { value: 'pending', label: 'Awaiting attestation' }, { value: 'no-email', label: 'Missing email' }]}
              />
            </Card>
            {filteredRecipients.length === 0 ? (
              <EmptyState>{recipients.length ? 'No matching recipients. Try another search or status filter.' : 'No recipient records yet. Add a recipient to start managing email attestations.'}</EmptyState>
            ) : (
              <View style={is.listCard}>
                {paginate(filteredRecipients, page, PAGE_SIZE).map((r, index) => (
                  <View key={r.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <Text style={s.serial}>{String((Math.min(page, Math.ceil(filteredRecipients.length / PAGE_SIZE)) - 1) * PAGE_SIZE + index + 1).padStart(2, '0')}</Text>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={is.rowTitle}>{r.recipientName}</Text>
                        {r.institutionReference ? <Text style={is.rowMeta}>Ref: {r.institutionReference}</Text> : null}
                        <Text style={is.rowSub}>{r.email ?? 'No email added'}</Text>
                        <RecipientStatus recipient={r} />
                        {r.email && !r.emailVerifiedAt
                          ? <Button small variant="outline" icon="shield-checkmark-outline" label="Attest this email" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => setAttesting(r)} />
                          : !r.email ? <Text style={is.rowMeta}>Add an email first</Text> : null}
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}
            <Pagination page={page} pageSize={PAGE_SIZE} total={filteredRecipients.length} noun="recipients" onChange={setPage} />
          </>
        ) : view === 'individual' ? (
          <>
            <View>
              <Text style={s.h2}>Individual certificate attestation</Text>
              <Text style={is.cardDesc}>Review individually issued certificates and attest recipient email addresses.</Text>
            </View>
            <Card style={{ gap: 10 }}>
              <Text style={is.cardTitle}>Issued individually</Text>
              <Text style={is.cardDesc}>{filteredIndividual.length} of {individual.length} certificate{individual.length === 1 ? '' : 's'}</Text>
              <SearchBar value={individualQuery} onChangeText={setIndividualQuery} placeholder="Search certificates or recipients" />
            </Card>
            {individual.length === 0 ? <EmptyState>No individually issued certificates yet.</EmptyState>
              : filteredIndividual.length === 0 ? <EmptyState>No individual certificates match your search.</EmptyState>
              : (
                <View style={is.listCard}>
                  {filteredIndividual.map((c, index) => (
                    <View key={c.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                      <Text style={is.rowTitle}>{c.title}</Text>
                      <Text style={is.rowSub}>{c.recipientName ?? c.studentName}{c.email ? ` · ${c.email}` : ' · No recipient email'}</Text>
                      <Text style={is.rowMeta}>{c.certificateId} · {c.status.replaceAll('_', ' ')}{c.emailVerifiedAt ? ' · Email attested' : ''}</Text>
                      <View style={is.actions}>
                        <Button small variant="outline" icon="eye-outline" label="View certificate" onPress={() => setViewingCert(c)} />
                        {c.email && c.recipientId && !c.emailVerifiedAt ? <Button small variant="outline" icon="shield-checkmark-outline" label="Attest email" onPress={() => attestFromCertificate(c)} /> : null}
                        {c.email && c.emailVerifiedAt ? (
                          <Button small icon="send-outline" disabled={invitations.includes(c.certificateId)}
                            label={invitations.includes(c.certificateId) ? 'Invitation queued' : 'Send claim invitation'}
                            onPress={() => { queueInvitation(c.certificateId); setNotice(`Claim invitation queued for ${c.email}.`) }} />
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}
          </>
        ) : (
          <>
            <View>
              <Text style={s.h2}>Bulk certificate attestation</Text>
              <Text style={is.cardDesc}>Review bulk-issued certificates by import and attest recipient email addresses for each group.</Text>
            </View>
            <Card style={{ gap: 10 }}>
              <Text style={is.cardTitle}>Bulk imports</Text>
              <Text style={is.cardDesc}>Only successfully issued certificates are shown; each upload stays separate.</Text>
              <SearchBar value={bulkQuery} onChangeText={setBulkQuery} placeholder="Search imports or certificates" />
            </Card>
            {groups.length === 0 ? <EmptyState>No bulk-imported certificates yet.</EmptyState>
              : filteredGroups.length === 0 ? <EmptyState>No bulk imports match your search.</EmptyState>
              : filteredGroups.map(g => (
                <Card key={g.jobId} style={{ gap: 10 }}>
                  <Text style={is.rowTitle}>Import #{g.jobId}</Text>
                  <Text style={is.rowSub}>{formatDateTime(g.jobCreatedAt)} · {g.certificates.length} successful certificate{g.certificates.length === 1 ? '' : 's'} · {g.jobStatus.replaceAll('_', ' ')}</Text>
                  <Button small variant="outline" icon="eye-outline" label="View certificates" style={{ alignSelf: 'flex-start' }} onPress={() => { setGroupQuery(''); setViewingGroup(g) }} />
                  {attestingJob === g.jobId ? (
                    <View style={s.attestBox}>
                      <Text style={is.rowSub}>This attests email addresses for issued certificates in this import and queues a claim invitation for each eligible, unclaimed certificate. Missing-email or not-yet-issued rows are skipped.</Text>
                      <TextField label="Verification evidence" multiline maxLength={1000} value={bulkEvidence} onChangeText={setBulkEvidence} placeholder="Describe the institution-held records used to confirm the emails in this import." />
                      <Checkbox checked={bulkConfirmed} onChange={setBulkConfirmed} label="I verified the eligible recipient email addresses in this import against institution-held records and authorize claim invitations to those addresses." />
                      <View style={is.actions}>
                        <Button small icon="send-outline" loading={bulkBusy} disabled={!bulkConfirmed || bulkEvidence.trim().length < 10 || bulkBusy}
                          label={bulkBusy ? 'Processing…' : 'Attest emails and queue invitations'} onPress={() => submitBulk(g.jobId)} />
                        <Button small variant="outline" label="Cancel" disabled={bulkBusy} onPress={() => { setAttestingJob(null); setBulkEvidence(''); setBulkConfirmed(false) }} />
                      </View>
                    </View>
                  ) : (
                    <Button small variant="outline" icon="shield-checkmark-outline" label="Attest emails and invite this group" style={{ alignSelf: 'flex-start' }} disabled={bulkBusy}
                      onPress={() => { setAttestingJob(g.jobId); setBulkEvidence(''); setBulkConfirmed(false) }} />
                  )}
                </Card>
              ))}
          </>
        )}
      </HolderScreen>

      <AddRecipientDialog
        visible={showAdd}
        title="Add recipient"
        subtitle="Enter the recipient details to create a record."
        onClose={() => setShowAdd(false)}
        onAdd={input => { addRecipient(input); setShowAdd(false); setPage(1); setNotice('Recipient record created.') }}
      />
      <AttestDialog
        recipient={attesting}
        onClose={() => setAttesting(null)}
        onAttest={evidence => {
          if (attesting) attestRecipient(attesting.id, evidence)
          setAttesting(null)
          setNotice('Recipient email attestation recorded.')
        }}
      />

      <Dialog visible={!!viewingGroup} onClose={() => setViewingGroup(null)} title={`Certificates from import #${viewingGroup?.jobId ?? ''}`}
        subtitle={viewingGroup ? `${formatDateTime(viewingGroup.jobCreatedAt)} · ${viewingGroup.certificates.length} certificate${viewingGroup.certificates.length === 1 ? '' : 's'} · ${viewingGroup.jobStatus.replaceAll('_', ' ')}` : undefined}>
        <SearchBar value={groupQuery} onChangeText={setGroupQuery} placeholder="Search recipient or certificate" />
        {groupCerts.length === 0 ? <Text style={is.rowSub}>No certificates in this import match your search.</Text> : groupCerts.map(c => (
          <View key={c.id} style={s.groupRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={is.rowTitle}>{c.recipientName ?? c.studentName}</Text>
              <Text style={is.rowMeta}>
                {c.email ?? 'No email'}{c.email ? (c.emailVerifiedAt ? ' · Attested' : ' · Pending') : ''}
              </Text>
              <Text style={is.rowMeta}>{c.title} · {c.certificateId} · {c.status.replaceAll('_', ' ')}</Text>
            </View>
            <Button small variant="outline" icon="eye-outline" label="View" onPress={() => { setViewingGroup(null); setViewingCert(c) }} />
          </View>
        ))}
      </Dialog>

      <CertificatePreviewDialog cert={viewingCert} onClose={() => setViewingCert(null)} />
    </View>
  )
}

function RecipientStatus({ recipient }: { recipient: IssuerRecipient }) {
  if (!recipient.email) return <StatusPill label="Email needed" tone="gray" />
  return recipient.emailVerifiedAt
    ? <StatusPill label="Attested" tone="green" icon="checkmark-circle" />
    : <StatusPill label="Pending" tone="amber" icon="alert-circle" />
}

function AttestDialog({ recipient, onClose, onAttest }: { recipient: IssuerRecipient | null; onClose: () => void; onAttest: (evidence: string) => void }) {
  const [evidence, setEvidence] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const close = () => { if (!busy) { setEvidence(''); setConfirmed(false); onClose() } }
  return (
    <Dialog visible={!!recipient} onClose={close} title="Attest recipient email" subtitle="Confirm the address using institution-held records.">
      <View style={is.softBox}>
        <Text style={is.rowTitle}>{recipient?.recipientName}</Text>
        <Text style={is.rowSub}>{recipient?.email}</Text>
      </View>
      <TextField label="Verification evidence" multiline maxLength={1000} value={evidence} onChangeText={setEvidence} placeholder="Describe the institution-held source used to confirm this email." />
      <Checkbox checked={confirmed} onChange={setConfirmed} label="I verified this recipient’s email against institution-held records." />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Cancel" variant="outline" disabled={busy} onPress={close} style={{ flex: 1 }} />
        <Button label={busy ? 'Recording...' : 'Attest this email'} loading={busy} disabled={!confirmed || evidence.trim().length < 10} style={{ flex: 1 }}
          onPress={() => {
            setBusy(true)
            setTimeout(() => { onAttest(evidence.trim()); setBusy(false); setEvidence(''); setConfirmed(false) }, 700)
          }} />
      </View>
    </Dialog>
  )
}

function CertificatePreviewDialog({ cert, onClose }: { cert: IssuerCertificateRecipient | null; onClose: () => void }) {
  const [previewFor, setPreviewFor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const showPreview = !!cert && previewFor === cert.certificateId
  return (
    <Dialog visible={!!cert} onClose={() => { setPreviewFor(null); onClose() }} title={cert?.title ?? ''} subtitle={cert?.certificateId}>
      {cert ? (
        <>
          <DetailRow label="Recipient" value={cert.recipientName ?? cert.studentName} />
          <DetailRow label="Email" value={cert.email ?? 'Not provided'} />
          <DetailRow label="Course" value={cert.course} />
          <DetailRow label="Certificate number" value={cert.certificateNumber ?? 'Not provided'} />
          <DetailRow label="Status" value={cert.status.replaceAll('_', ' ')} />
          <DetailRow label="Email attestation" value={cert.emailVerifiedAt ? 'Attested' : cert.email ? 'Awaiting attestation' : 'Email not provided'} />
          <DetailRow label="Institution reference" value={cert.institutionReference ?? 'Not provided'} />
          <DetailRow label="Issued" value={cert.issuedAt ? formatDateTime(cert.issuedAt) : 'Not issued yet'} />
          {cert.status === 'issued' && !showPreview ? (
            <Button label={busy ? 'Loading certificate…' : 'Preview certificate PDF'} icon="eye-outline" loading={busy} style={{ alignSelf: 'flex-start' }}
              onPress={() => { setBusy(true); setTimeout(() => { setBusy(false); setPreviewFor(cert.certificateId) }, 700) }} />
          ) : null}
          {showPreview ? (
            <View style={s.pdf}>
              <Ionicons name="ribbon-outline" size={26} color={H.brand} />
              <Text style={s.pdfTitle}>{cert.title}</Text>
              <Text style={is.rowSub}>This is to certify that</Text>
              <Text style={s.pdfName}>{cert.recipientName ?? cert.studentName}</Text>
              <Text style={is.rowSub}>has completed {cert.course}</Text>
              <Ionicons name="qr-code-outline" size={30} color={H.navy} style={{ marginTop: 6 }} />
              <Text style={is.rowMeta}>Demo preview — the real PDF is rendered by the server.</Text>
            </View>
          ) : null}
        </>
      ) : null}
    </Dialog>
  )
}

const s = StyleSheet.create({
  h2: { fontSize: 18, fontWeight: '700', color: H.navy },
  serial: { width: 24, fontSize: 13, color: H.muted3, fontVariant: ['tabular-nums'] },
  attestBox: { backgroundColor: H.softBlue, borderRadius: 12, padding: 12, gap: 12 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: H.divider },
  pdf: { borderWidth: 6, borderColor: H.blueBg, borderRadius: 8, padding: 18, alignItems: 'center', gap: 4 },
  pdfTitle: { fontSize: 17, fontWeight: '800', color: H.navy, textAlign: 'center' },
  pdfName: { fontSize: 18, fontWeight: '700', color: H.brand },
})

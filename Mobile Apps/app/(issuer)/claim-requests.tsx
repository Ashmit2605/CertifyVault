import { useMemo, useState } from 'react'
import { ActivityIndicator, Image, RefreshControl, Text, View } from 'react-native'
import * as Sharing from 'expo-sharing'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, Card, EmptyState, HolderScreen, StatusPill, TextField } from '@/components/dashboard/ui'
import PdfPreview from '@/components/holder/PdfPreview'
import { Eyebrow, issuerStyles as is } from '@/components/issuer/ui'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import { downloadCertificatePdfForPreview } from '@/lib/api/certificates'
import {
  CLAIM_PROOF_TYPE_LABELS,
  decideIssuerClaim,
  downloadIssuerClaimEvidence,
  listIssuerClaims,
  type IssuerClaimEvidenceFile,
  type IssuerClaimRequest,
} from '@/lib/api/issuerLifecycle'

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatProofLabel(value: string | null) {
  if (!value) return 'Not provided'
  return CLAIM_PROOF_TYPE_LABELS[value] ?? value.replaceAll('_', ' ')
}

function normalizeText(value: string | null) {
  return value ? value.trim().toLowerCase().replace(/\s+/g, ' ') : ''
}

function identityMatch(claim: IssuerClaimRequest) {
  const requesterName = normalizeText(claim.requesterName)
  const recordName = normalizeText(claim.studentName)
  const requesterEmail = normalizeText(claim.requesterEmail)
  const recordEmail = normalizeText(claim.recordEmail)
  const hasRequesterName = Boolean(requesterName)
  const emailComparable = Boolean(requesterEmail && recordEmail)
  return {
    hasRequesterName,
    nameMatches: Boolean(requesterName && recordName && requesterName === recordName),
    emailComparable,
    emailMatches: emailComparable && requesterEmail === recordEmail,
  }
}

function claimTone(status: string) {
  if (status === 'claimed' || status === 'approved') return 'green' as const
  if (status === 'rejected') return 'red' as const
  return 'amber' as const
}

export default function ClaimRequests() {
  const requireToken = useApiToken()
  const fetchClaims = (token: string) => listIssuerClaims(token)
  const { data, loading, error, reload } = useApiQuery(fetchClaims, 'Claim requests could not be loaded.')
  const claims = useMemo(() => data ?? [], [data])
  const [selected, setSelected] = useState<IssuerClaimRequest | null>(null)
  const [busyClaim, setBusyClaim] = useState<number | null>(null)
  const [busyDecision, setBusyDecision] = useState<'approve' | 'reject' | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const pending = useMemo(() => claims.filter(claim => claim.status === 'requested'), [claims])
  const history = useMemo(() => claims.filter(claim => claim.status !== 'requested'), [claims])

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  const decide = async (claim: IssuerClaimRequest, decision: 'approve' | 'reject', reason: string) => {
    if (reason.trim().length < 10 || busyClaim !== null) return false
    setBusyClaim(claim.id)
    setBusyDecision(decision)
    setActionError('')
    setNotice('')
    try {
      await decideIssuerClaim(await requireToken(), claim.id, decision, reason.trim())
      setSelected(null)
      setNotice(`Claim ${decision === 'approve' ? 'approved' : 'rejected'}.`)
      await reload()
      return true
    } catch (decisionError) {
      setActionError(decisionError instanceof Error ? decisionError.message : 'The claim decision could not be saved.')
      return false
    } finally {
      setBusyClaim(null)
      setBusyDecision(null)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <View>
          <Eyebrow>Issuer review queue</Eyebrow>
          <Text style={{ fontSize: 24, fontWeight: '700', color: H.navy }}>Credential claims</Text>
          <Text style={[is.cardDesc, { marginTop: 4 }]}>Compare supporting proof with the original certificate before granting wallet access.</Text>
        </View>
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{error}</Banner>
            <Button small variant="outline" label="Retry loading claims" onPress={() => void reload()} />
          </View>
        ) : null}
        {loading && !data ? <ActivityIndicator color={H.brand} /> : null}
        {!loading && !error && claims.length === 0 ? <EmptyState>No claim requests have been submitted.</EmptyState> : null}
        {claims.length > 0 ? (
          <>
            <Text style={is.cardTitle}>Pending requests ({pending.length})</Text>
            {pending.length === 0 ? <EmptyState>No claim requests are currently awaiting review.</EmptyState> : pending.map(claim => {
              const match = identityMatch(claim)
              const canReview = claim.claimMethod === 'institution_search'
              const firstProof = claim.evidenceFiles[0]
              return (
                <Card key={claim.id} style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={is.cardTitle}>{claim.title}</Text>
                      <Text style={is.rowSub}>{claim.studentName} · {claim.certificateId}</Text>
                      <Text style={is.rowMeta}>{claim.claimMethod.replaceAll('_', ' ')} · {formatDate(claim.createdAt)}</Text>
                    </View>
                    <StatusPill label={claim.status} tone={claimTone(claim.status)} />
                  </View>
                  <View style={is.softBox}>
                    <Text style={is.rowMeta}>Requester account</Text>
                    <Text style={is.rowTitle}>{claim.requesterName ?? 'Not linked'}</Text>
                    <Text style={is.rowSub}>{claim.requesterEmail ?? '—'}</Text>
                  </View>
                  <View style={{ gap: 5 }}>
                    <Text style={is.rowMeta}>Identity match</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {match.hasRequesterName ? <StatusPill label={match.nameMatches ? 'Name match' : 'Name differs'} tone={match.nameMatches ? 'green' : 'amber'} /> : null}
                      {match.emailComparable ? <StatusPill label={match.emailMatches ? 'Email match' : 'Different email'} tone={match.emailMatches ? 'green' : 'amber'} /> : null}
                      {!match.hasRequesterName && !match.emailComparable ? <Text style={is.rowMeta}>No identity fields available to compare.</Text> : null}
                    </View>
                    <Text style={is.rowMeta}>Certificate record email: {claim.recordEmail ?? 'No email on record'}</Text>
                  </View>
                  <View style={is.softBox}>
                    <Text style={is.rowMeta}>Supporting proof</Text>
                    <Text style={is.rowTitle}>{firstProof ? formatProofLabel(firstProof.proofType) : formatProofLabel(claim.evidenceCategory)}</Text>
                    <Text style={is.rowSub}>{firstProof ? `${firstProof.fileName} · ${formatFileSize(firstProof.size)}` : 'No proof file attached'}</Text>
                  </View>
                  {claim.decisionReason ? <Text style={is.rowSub}>Review note: {claim.decisionReason}</Text> : null}
                  <Button small variant="outline" icon="documents-outline" label={canReview ? 'Review side-by-side' : 'View comparison'}
                    onPress={() => { setSelected(claim); setActionError('') }} />
                </Card>
              )
            })}
            {history.length > 0 ? (
              <>
                <Text style={is.cardTitle}>Decision history ({history.length})</Text>
                <View style={is.listCard}>
                  {history.map((claim, index) => {
                    const approved = claim.status === 'claimed' || claim.status === 'approved'
                    const recipient = claim.requesterName
                      ? claim.requesterEmail ? `${claim.requesterName} (${claim.requesterEmail})` : claim.requesterName
                      : claim.requesterEmail ?? claim.studentName
                    return (
                      <View key={claim.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                        <StatusPill label={approved ? 'Approved' : 'Rejected'} tone={approved ? 'green' : 'red'} />
                        <Text style={is.rowTitle}>{claim.title}</Text>
                        <Text style={is.rowSub}>{claim.certificateId} · {recipient}</Text>
                        <Text style={is.rowMeta}>{formatDate(claim.reviewedAt ?? claim.createdAt)}</Text>
                        {claim.decisionReason ? <Text style={is.rowMeta}>Decision note: {claim.decisionReason}</Text> : null}
                      </View>
                    )
                  })}
                </View>
              </>
            ) : null}
          </>
        ) : null}
      </HolderScreen>

      <ClaimReviewDialog
        claim={selected}
        requireToken={requireToken}
        busyDecision={busyClaim === selected?.id ? busyDecision : null}
        actionError={actionError}
        onClose={() => { if (busyClaim === null) setSelected(null) }}
        onDecide={decide}
      />
    </View>
  )
}

function ClaimReviewDialog({
  claim,
  requireToken,
  busyDecision,
  actionError,
  onClose,
  onDecide,
}: {
  claim: IssuerClaimRequest | null
  requireToken: () => Promise<string>
  busyDecision: 'approve' | 'reject' | null
  actionError: string
  onClose: () => void
  onDecide: (claim: IssuerClaimRequest, decision: 'approve' | 'reject', reason: string) => Promise<boolean>
}) {
  const [fileIndex, setFileIndex] = useState(0)
  const [proofUri, setProofUri] = useState<string | null>(null)
  const [proofLoading, setProofLoading] = useState(false)
  const [proofError, setProofError] = useState('')
  const [proofShareError, setProofShareError] = useState('')
  const [certificateUri, setCertificateUri] = useState<string | null>(null)
  const [certificateLoading, setCertificateLoading] = useState(false)
  const [certificateError, setCertificateError] = useState('')
  const [reason, setReason] = useState('')
  const [validationError, setValidationError] = useState('')
  const file: IssuerClaimEvidenceFile | undefined = claim?.evidenceFiles[fileIndex]
  const match = claim ? identityMatch(claim) : null
  const reviewable = claim?.status === 'requested' && claim.claimMethod === 'institution_search'
  const busy = busyDecision !== null

  const loadProof = async () => {
    if (!claim || !file) return
    setProofLoading(true)
    setProofError('')
    try {
      setProofUri(await downloadIssuerClaimEvidence(await requireToken(), claim.id, file))
    } catch (loadError) {
      setProofError(loadError instanceof Error ? loadError.message : 'Supporting proof could not be loaded.')
    } finally {
      setProofLoading(false)
    }
  }

  const loadCertificate = async () => {
    if (!claim) return
    setCertificateLoading(true)
    setCertificateError('')
    try {
      setCertificateUri(await downloadCertificatePdfForPreview(await requireToken(), claim.certificateId))
    } catch (loadError) {
      setCertificateError(loadError instanceof Error ? loadError.message : 'Original certificate PDF could not be loaded.')
    } finally {
      setCertificateLoading(false)
    }
  }

  const shareFile = async (uri: string, mimeType: string, title: string) => {
    setProofShareError('')
    try {
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.')
      await Sharing.shareAsync(uri, { mimeType, dialogTitle: title })
    } catch (shareError) {
      setProofShareError(shareError instanceof Error ? shareError.message : 'The file could not be shared.')
    }
  }

  const review = async (decision: 'approve' | 'reject') => {
    if (!claim) return
    const trimmed = reason.trim()
    if (trimmed.length < 10) {
      setValidationError('Enter at least 10 characters explaining your review decision.')
      return
    }
    setValidationError('')
    if (await onDecide(claim, decision, trimmed)) setReason('')
  }

  return (
    <Dialog
      visible={!!claim}
      onClose={onClose}
      title={claim?.title ?? ''}
      subtitle={claim ? `Certificate ID: ${claim.certificateId}` : undefined}
    >
      {claim && match ? (
        <>
          <View style={is.softBox}>
            <Text style={is.cardTitle}>Requester and record comparison</Text>
            <Text style={is.rowMeta}>Requester: {claim.requesterName ?? 'Not available'} · {claim.requesterEmail ?? '—'}</Text>
            <Text style={is.rowMeta}>Certificate record: {claim.studentName} · {claim.recordEmail ?? 'No email on record'}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              <StatusPill label={match.hasRequesterName ? (match.nameMatches ? 'Account name matches' : 'Account name differs') : 'Requester name unavailable'} tone={match.nameMatches ? 'green' : 'amber'} />
              <StatusPill label={match.emailComparable ? (match.emailMatches ? 'Email matches record' : 'Different email from record') : 'No record email to compare'} tone={match.emailMatches ? 'green' : 'amber'} />
            </View>
          </View>
          <Text style={is.rowMeta}>
            {claim.course ? `${claim.course} · ` : ''}{claim.issueDate ? `Issued ${claim.issueDate}` : ''}
          </Text>

          <Card style={{ gap: 8 }}>
            <Text style={is.cardTitle}>Supporting proof</Text>
            {claim.evidenceFiles.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {claim.evidenceFiles.map((item, index) => (
                  <Button key={item.id} small variant={fileIndex === index ? 'primary' : 'outline'}
                    label={formatProofLabel(item.proofType)} disabled={proofLoading}
                    onPress={() => { setFileIndex(index); setProofUri(null); setProofError('') }} />
                ))}
              </View>
            ) : null}
            {file ? (
              <>
                <Text style={is.rowMeta}>{formatProofLabel(file.proofType)} · {file.fileName} · {formatFileSize(file.size)}</Text>
                {file.note ? <Text style={is.rowSub}>Holder note: {file.note}</Text> : null}
                <View style={{ height: 300, backgroundColor: '#F1F5F9', borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                  {proofLoading ? <ActivityIndicator color={H.brand} /> : proofError ? <Banner tone="error">{proofError}</Banner> : proofUri ? (
                    file.mimeType.startsWith('image/')
                      ? <Image source={{ uri: proofUri }} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
                      : <PdfPreview uri={proofUri} scale={1} onLoadComplete={() => undefined} onPageChanged={() => undefined} onError={setProofError} />
                  ) : <Text style={is.rowMeta}>Load this authenticated proof file to review it.</Text>}
                </View>
                <View style={is.actions}>
                  {!proofUri ? <Button small label={proofError ? 'Retry proof' : 'Load proof'} loading={proofLoading} onPress={() => void loadProof()} /> : null}
                  {proofUri ? <Button small variant="outline" icon="share-outline" label="Share proof" onPress={() => void shareFile(proofUri, file.mimeType, file.fileName)} /> : null}
                </View>
                {proofShareError ? <Banner tone="error">{proofShareError}</Banner> : null}
              </>
            ) : <EmptyState>No supporting proof file was attached to this claim.</EmptyState>}
          </Card>

          <Card style={{ gap: 8 }}>
            <Text style={is.cardTitle}>Original certificate (institution record)</Text>
            <Text style={is.rowMeta}>{claim.studentName} · {claim.certificateId}</Text>
            {certificateLoading ? <ActivityIndicator color={H.brand} /> : certificateError ? (
              <View style={{ gap: 8 }}>
                <Banner tone="error">{certificateError}</Banner>
                <Button small variant="outline" label="Retry certificate PDF" onPress={() => void loadCertificate()} />
              </View>
            ) : certificateUri ? (
              <View style={{ height: 300 }}>
                <PdfPreview uri={certificateUri} scale={1} onLoadComplete={() => undefined} onPageChanged={() => undefined} onError={setCertificateError} />
              </View>
            ) : (
              <Button small variant="outline" icon="eye-outline" label="Load original certificate PDF" onPress={() => void loadCertificate()} />
            )}
          </Card>

          {reviewable ? (
            <Card style={{ gap: 10 }}>
              <TextField label="Decision rationale" multiline maxLength={1000} value={reason} editable={!busy} onChangeText={value => { setReason(value); setValidationError('') }}
                placeholder="Record the proof checked and reason for your decision." error={validationError || undefined} />
              {actionError ? <Banner tone="error">{actionError}</Banner> : null}
              <View style={is.actions}>
                <Button small variant="dangerOutline" label="Reject claim" disabled={busy} loading={busyDecision === 'reject'}
                  onPress={() => void review('reject')} />
                <Button small label="Approve claim" disabled={busy} loading={busyDecision === 'approve'}
                  onPress={() => void review('approve')} />
              </View>
            </Card>
          ) : (
            <Text style={is.rowMeta}>{claim.decisionReason ? `Decision note: ${claim.decisionReason}` : 'This claim is not awaiting manual review.'}</Text>
          )}
        </>
      ) : null}
    </Dialog>
  )
}

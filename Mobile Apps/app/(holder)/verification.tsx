import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native'
import type { ReactNode } from 'react'
import * as Clipboard from 'expo-clipboard'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, Card, EmptyState, HolderScreen, PageTitle, StatusPill, useToast, type IconName, type Tone } from '@/components/dashboard/ui'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { getHolderVerificationReports, getVerificationReportDetail, type VerificationReportDetail, type VerificationReportSummary } from '@/lib/api/verification'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

type Verdict = 'valid' | 'invalid' | 'revoked' | 'expired' | 'pending' | 'failed' | 'unavailable' | 'review'
const verdictMeta: Record<Verdict, { label: string; tone: Tone; icon: IconName }> = {
  valid: { label: 'Verified authentic', tone: 'green', icon: 'checkmark-circle-outline' },
  invalid: { label: 'Tampered / invalid', tone: 'red', icon: 'close-circle-outline' },
  revoked: { label: 'Revoked', tone: 'red', icon: 'shield-outline' },
  expired: { label: 'Expired', tone: 'amber', icon: 'time-outline' },
  pending: { label: 'Pending / processing', tone: 'blue', icon: 'hourglass-outline' },
  failed: { label: 'Failed', tone: 'red', icon: 'alert-circle-outline' },
  unavailable: { label: 'Unavailable', tone: 'gray', icon: 'help-circle-outline' },
  review: { label: 'Needs review', tone: 'amber', icon: 'alert-circle-outline' },
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function getReportVerdict(
  status: string,
  outcome: string,
  reportJson?: Record<string, unknown>,
): Verdict {
  const normalizedStatus = status.trim().toUpperCase()
  const normalizedOutcome = outcome.trim().toUpperCase()
  const original = record(reportJson?.originalRecord)
  const cryptographic = record(reportJson?.cryptographicVerification)
  const cryptoChecks = record(reportJson?.cryptographicChecks)
  const blockchain = record(cryptographic?.blockchain) ?? record(cryptoChecks?.blockchain)
  const lifecycle = (text(original?.lifecycleStatus) ?? '').toUpperCase()
  const blockchainStatus = (text(blockchain?.status) ?? '').toUpperCase()

  if ([lifecycle, blockchainStatus, normalizedStatus, normalizedOutcome].some(value => value.includes('REVOK'))) return 'revoked'
  if ([lifecycle, normalizedStatus, normalizedOutcome].some(value => value.includes('EXPIR'))) return 'expired'
  if (normalizedOutcome === 'VERIFIED_AUTHENTIC') return 'valid'
  if (normalizedOutcome === 'VERIFIED_TAMPERED') return 'invalid'
  if ([normalizedStatus, normalizedOutcome].some(value =>
    value.includes('TAMPER') || value.includes('MISMATCH') || value.includes('INVALID'),
  )) return 'invalid'
  if ([normalizedStatus, normalizedOutcome].some(value => value.includes('FAILED'))) return 'failed'
  if ([normalizedStatus, normalizedOutcome].some(value => value.includes('PROCESSING') || value.includes('PENDING'))) return 'pending'
  if ([normalizedStatus, normalizedOutcome].some(value =>
    value.includes('UNAVAILABLE') || value.includes('NOT_FOUND') || value.includes('NOT_AVAILABLE'),
  )) return 'unavailable'
  if (
    normalizedStatus.includes('MANUAL_REVIEW') ||
    ['INCONCLUSIVE', 'SUSPICIOUS', 'UNVERIFIED'].some(value =>
      normalizedOutcome.includes(value) || normalizedStatus.includes(value),
    )
  ) return 'review'
  return 'review'
}

function formatDate(value: string | null | undefined, includeTime = false) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-GB', includeTime
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', year: 'numeric' })
}

function formatLabel(value: string) {
  return value.replace(/[_-]+/g, ' ').toLowerCase().replace(/\b\w/g, char => char.toUpperCase())
}

export default function Verification() {
  const requireToken = useApiToken()
  const { data, loading, error, reload } = useApiQuery(
    getHolderVerificationReports,
    'Unable to load your verification reports.',
  )
  const reports = useMemo(() => data ?? [], [data])
  const [activeReport, setActiveReport] = useState<VerificationReportSummary | null>(null)
  const [detail, setDetail] = useState<VerificationReportDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const detailRequest = useRef(0)
  const [toast, showToast] = useToast()

  useEffect(() => () => {
    detailRequest.current += 1
  }, [])

  const openReport = useCallback(async (report: VerificationReportSummary) => {
    const requestId = ++detailRequest.current
    setActiveReport(report)
    setDetail(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      const token = await requireToken()
      const result = await getVerificationReportDetail(token, report.id)
      if (detailRequest.current === requestId) setDetail(result)
    } catch (requestError) {
      if (detailRequest.current === requestId) {
        setDetailError(requestError instanceof Error ? requestError.message : 'Unable to load this verification report.')
      }
    } finally {
      if (detailRequest.current === requestId) setDetailLoading(false)
    }
  }, [requireToken])

  const closeReport = () => {
    detailRequest.current += 1
    setActiveReport(null)
    setDetail(null)
    setDetailError('')
    setDetailLoading(false)
  }

  const copyValue = async (label: string, value: string) => {
    try {
      await Clipboard.setStringAsync(value)
      showToast(`${label} copied.`)
    } catch {
      showToast(`Unable to copy ${label.toLowerCase()}.`)
    }
  }

  const validCount = reports.filter(item => getReportVerdict(item.status, item.overallOutcome) === 'valid').length
  const reviewCount = reports.filter(item => getReportVerdict(item.status, item.overallOutcome) === 'review').length
  const flaggedCount = reports.length - validCount - reviewCount

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen
        refreshControl={
          <RefreshControl
            refreshing={loading && data !== null}
            onRefresh={() => void reload()}
            tintColor={H.brand}
            colors={[H.brand]}
          />
        }
      >
        <PageTitle title="Certificate Verification" subtitle="Review verification reports shared with you by verifiers" />

        {error ? (
          <Banner
            tone="error"
            action={<Button label="Retry" small variant="ghost" onPress={() => void reload()} />}
          >
            {error}
          </Banner>
        ) : null}

        {loading && data === null ? (
          <View style={s.loading}>
            <ActivityIndicator color={H.brand} />
            <Text style={s.muted}>Loading your verification reports…</Text>
          </View>
        ) : reports.length === 0 ? (
          !error ? <EmptyState>No verification reports have been shared with you yet.</EmptyState> : null
        ) : (
          <>
            <View style={s.stats}>
              <Stat label="Reports" value={reports.length} tone="neutral" />
              <Stat label="Verified authentic" value={validCount} tone="good" />
              <Stat label="Needs review" value={reviewCount} tone="review" />
              <Stat label="Other results" value={flaggedCount} tone="other" />
            </View>

            <View style={s.listHeader}>
              <Text style={s.sectionTitle}>Verification reports</Text>
              <Text style={s.muted}>Tap a report to view its findings and available proof details.</Text>
            </View>
            <View style={s.list}>
              {reports.map((item, index) => {
                const verdict = verdictMeta[getReportVerdict(item.status, item.overallOutcome)]
                return (
                  <Card key={item.id} style={[s.reportCard, index > 0 && s.reportDivider]}>
                    <View style={s.rowTop}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={s.verifier}>{item.verifierName || 'Verifier'}</Text>
                        {item.verifierEmail ? <Text style={s.muted}>{item.verifierEmail}</Text> : null}
                        <Text style={s.reportRef}>{item.reportRef}</Text>
                      </View>
                      <StatusPill label={verdict.label} tone={verdict.tone} icon={verdict.icon} bordered />
                    </View>
                    <View style={s.cardMeta}>
                      <DetailRow label="Certificate" value={item.certificateTitle || item.certificateId || 'Not specified'} />
                      {item.institutionName ? <DetailRow label="Issuer" value={item.institutionName} /> : null}
                      <DetailRow label="Received" value={formatDate(item.sentToHolderAt ?? item.createdAt, true)} />
                      <DetailRow label="Outcome" value={formatLabel(item.overallOutcome)} />
                      {item.authenticityScore !== null ? <DetailRow label="Authenticity score" value={`${item.authenticityScore} / 100`} /> : null}
                    </View>
                    <Button
                      label="View report details"
                      variant="outline"
                      style={s.viewButton}
                      onPress={() => void openReport(item)}
                    />
                  </Card>
                )
              })}
            </View>
          </>
        )}
      </HolderScreen>

      <Dialog
        visible={activeReport !== null}
        onClose={closeReport}
        title="Verification report"
        subtitle={activeReport?.reportRef}
      >
        {detailLoading ? (
          <View style={s.loading}>
            <ActivityIndicator color={H.brand} />
            <Text style={s.muted}>Loading report details…</Text>
          </View>
        ) : detailError ? (
          <View style={{ gap: 12 }}>
            <Banner tone="error">{detailError}</Banner>
            {activeReport ? <Button label="Retry" onPress={() => void openReport(activeReport)} /> : null}
          </View>
        ) : detail ? (
          <ReportDetails report={detail} onCopy={copyValue} />
        ) : null}
      </Dialog>
      {toast}
    </View>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone: 'neutral' | 'good' | 'review' | 'other' }) {
  const colors = {
    neutral: { bg: '#FFFFFF', border: H.cardBorder, label: H.muted, value: H.navy },
    good: { bg: H.greenBg, border: '#BBF7D0', label: H.greenDark, value: H.green },
    review: { bg: H.amberBg, border: H.amberBorder, label: H.amberText, value: H.amber },
    other: { bg: H.roseBg, border: H.roseBg, label: H.roseDark, value: H.red },
  }[tone]
  return (
    <View style={[s.stat, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      <Text style={[s.statLabel, { color: colors.label }]}>{label}</Text>
      <Text style={[s.statValue, { color: colors.value }]}>{value}</Text>
    </View>
  )
}

function ReportDetails({
  report,
  onCopy,
}: {
  report: VerificationReportDetail
  onCopy: (label: string, value: string) => void
}) {
  const json = report.reportJson
  const originalRecord = record(json.originalRecord)
  const uploadedDocument = record(json.uploadedDocument)
  const pdfHash = record(json.pdfHashComparison)
  const crypto = record(json.cryptographicVerification)
  const cryptoChecks = record(json.cryptographicChecks)
  const blockchain = record(crypto?.blockchain) ?? record(cryptoChecks?.blockchain)
  const certificateHashCheck = record(crypto?.certificateHash)
  const storedHashCheck = record(cryptoChecks?.storedPdfHash)
  const verdict = verdictMeta[getReportVerdict(report.status, report.overallOutcome, json)]
  const reasons = Array.isArray(json.reasons) ? json.reasons.filter((reason): reason is string => typeof reason === 'string') : []
  const blockchainStatus = text(blockchain?.status)
  const blockchainNetwork = text(blockchain?.network)
  const transactionHash = text(blockchain?.txHash)
  const contractAddress = text(blockchain?.contractAddress) ?? text(originalRecord?.contractAddress)
  const uploadedSha256 = text(uploadedDocument?.sha256) ?? text(pdfHash?.uploadedSha256)
  const originalSha256 = text(pdfHash?.originalSha256)
  const certificateNumber = text(originalRecord?.certificateNumber)
  const certificateType = text(originalRecord?.certificateType)
  const issueDate = text(originalRecord?.issueDate)
  const lifecycleStatus = text(originalRecord?.lifecycleStatus)
  const certificateHashStatus = text(certificateHashCheck?.status) ?? text(storedHashCheck?.integrityStatus)

  return (
    <View style={s.detailContent}>
      <StatusPill label={verdict.label} tone={verdict.tone} icon={verdict.icon} bordered />
      <DetailRow label="Backend outcome" value={formatLabel(report.overallOutcome)} />
      <DetailRow label="Report status" value={formatLabel(report.status)} />
      <DetailRow label="Verification mode" value={formatLabel(report.verificationMode)} />
      <DetailRow label="Received" value={formatDate(report.sentToHolderAt ?? report.createdAt, true)} />
      <DetailRow label="Verifier" value={report.verifierName} />
      {report.verifierEmail ? <DetailRow label="Verifier email" value={report.verifierEmail} /> : null}

      <Section title="Certificate">
        <DetailRow label="Title" value={report.certificateTitle || 'Not provided'} />
        <DetailRow label="Certificate ID" value={report.certificateId || 'Not provided'} />
        {certificateNumber ? <DetailRow label="Certificate number" value={certificateNumber} /> : null}
        {certificateType ? <DetailRow label="Certificate type" value={certificateType} /> : null}
        <DetailRow label="Issuer / institution" value={report.institutionName || text(originalRecord?.institutionName) || 'Not provided'} />
        {report.studentName ? <DetailRow label="Holder" value={report.studentName} /> : null}
        {issueDate ? <DetailRow label="Issue date" value={formatDate(issueDate)} /> : null}
        {lifecycleStatus ? <DetailRow label="Certificate lifecycle status" value={formatLabel(lifecycleStatus)} /> : null}
      </Section>

      {report.authenticityScore !== null || report.riskScore !== null ? (
        <Section title="Assessment">
          {report.authenticityScore !== null ? <DetailRow label="Authenticity score" value={`${report.authenticityScore} / 100`} /> : null}
          {report.riskScore !== null ? <DetailRow label="Fraud risk score" value={`${report.riskScore} / 100`} /> : null}
        </Section>
      ) : null}

      {blockchainStatus || blockchainNetwork || transactionHash || contractAddress || certificateHashStatus || uploadedSha256 || originalSha256 ? (
        <Section title="Cryptographic and blockchain checks">
          {certificateHashStatus ? <DetailRow label="Stored certificate hash check" value={formatLabel(certificateHashStatus)} /> : null}
          {uploadedSha256 ? <CopyRow label="Uploaded document SHA-256" value={uploadedSha256} onCopy={onCopy} /> : null}
          {originalSha256 ? <CopyRow label="Original PDF SHA-256" value={originalSha256} onCopy={onCopy} /> : null}
          {blockchainStatus ? <DetailRow label="Blockchain proof result" value={formatLabel(blockchainStatus)} /> : null}
          {blockchainNetwork ? <DetailRow label="Network" value={blockchainNetwork} /> : null}
          {transactionHash ? <CopyRow label="Blockchain transaction" value={transactionHash} onCopy={onCopy} /> : null}
          {contractAddress ? <CopyRow label="Contract address" value={contractAddress} onCopy={onCopy} /> : null}
          <Text style={s.note}>A transaction hash alone does not establish that a certificate is valid. The report outcome above is the backend&apos;s verification result.</Text>
        </Section>
      ) : null}

      {report.verifierNote ? (
        <Section title="Verifier note">
          <Text style={s.body}>{report.verifierNote}</Text>
        </Section>
      ) : null}
      {reasons.length > 0 ? (
        <Section title="Verification findings">
          {reasons.map((reason, index) => <Text key={`${index}-${reason}`} style={s.body}>• {reason}</Text>)}
        </Section>
      ) : null}
    </View>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      <View style={{ gap: 10 }}>{children}</View>
    </View>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.detailRow}>
      <Text style={s.detailLabel}>{label}</Text>
      <Text selectable style={s.detailValue}>{value}</Text>
    </View>
  )
}

function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy: (label: string, value: string) => void }) {
  return (
    <View style={s.copyRow}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={s.detailLabel}>{label}</Text>
        <Text selectable style={s.hash}>{value}</Text>
      </View>
      <Button
        label="Copy"
        icon="copy-outline"
        small
        variant="outline"
        onPress={() => onCopy(label, value)}
      />
    </View>
  )
}

const s = StyleSheet.create({
  loading: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 12 },
  muted: { color: H.muted, fontSize: 13 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexGrow: 1, flexBasis: '46%', minWidth: 140, borderWidth: 1, borderRadius: 14, padding: 14 },
  statLabel: { fontSize: 12, fontWeight: '600' },
  statValue: { fontSize: 25, fontWeight: '700', marginTop: 6 },
  listHeader: { gap: 4 },
  sectionTitle: { color: H.navy, fontSize: 15, fontWeight: '700' },
  list: { gap: 12 },
  reportCard: { padding: 16, gap: 14, borderRadius: 16, ...cardShadow },
  reportDivider: { marginTop: 0 },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  verifier: { color: H.navy, fontSize: 15, fontWeight: '700' },
  reportRef: { color: H.muted2, fontSize: 12, fontWeight: '600' },
  cardMeta: { gap: 10 },
  viewButton: { alignSelf: 'flex-start' },
  detailContent: { gap: 14 },
  section: { borderWidth: 1, borderColor: H.cardBorder, borderRadius: 14, padding: 14, gap: 12, backgroundColor: '#FFFFFF' },
  detailRow: { gap: 3 },
  detailLabel: { color: H.muted2, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  detailValue: { color: H.navy, fontSize: 14, lineHeight: 20 },
  copyRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  hash: { color: H.navy, fontSize: 12, lineHeight: 18, fontFamily: 'monospace' },
  body: { color: H.navy, fontSize: 13, lineHeight: 19 },
  note: { color: H.muted, fontSize: 12, lineHeight: 18 },
})

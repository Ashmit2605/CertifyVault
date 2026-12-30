import { useCallback, useMemo, useState, useEffect } from 'react'
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Chip, EmptyState, HolderScreen, StatusPill, type IconName, type Tone } from '@/components/dashboard/ui'
import { IconButton, Pagination, SearchBar, StepList, SummaryTile, TileGrid, issuerStyles as is } from '@/components/issuer/ui'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import { listCertificates, type CertificateRecord } from '@/lib/api/certificates'
import {
  getVerificationReportDetail,
  listIssuerVerifierAlerts,
  updateIssuerVerifierAlertStatus,
  type IssuerAlertStatus,
  type VerificationReportDetail,
  type VerificationReportSummary,
} from '@/lib/api/verification'

type RiskLevel = 'High' | 'Medium' | 'Low'
type FlagKind = 'blockchain' | 'revoked' | 'failed' | 'warning' | 'verifier'
type AlertStatus = 'Needs Review' | 'Resolved'
type FraudFlag = { kind: FlagKind; text: string }
type FraudAlert = {
  id: string
  source: 'system' | 'verifier'
  reportId?: number
  reportRef?: string
  verifierName?: string
  verifierNote?: string | null
  overallOutcome?: string
  issuerStatus?: IssuerAlertStatus
  certificateId: string
  studentName: string
  title: string
  course: string
  risk: number
  riskLevel: RiskLevel
  status: AlertStatus
  flags: FraudFlag[]
  issuedAt: string | null
  registrationStatus: string
  revocationStatus: string
  revocationReason: string | null
  blockchainTxHash: string | null
  blockchainNetwork: string | null
  blockchainBlockNumber: string | null
}

const TABS = ['All', 'High Risk', 'Medium Risk', 'Low Risk', 'Resolved'] as const
type Tab = (typeof TABS)[number]
const PAGE_SIZE = 25
const riskColor: Record<RiskLevel, string> = { High: H.rose, Medium: '#F59E0B', Low: '#10B981' }
const riskTone: Record<RiskLevel, Tone> = { High: 'red', Medium: 'amber', Low: 'green' }
const flagIcon: Record<FlagKind, IconName> = {
  blockchain: 'link-outline',
  revoked: 'shield-outline',
  failed: 'ban-outline',
  warning: 'warning-outline',
  verifier: 'shield-checkmark-outline',
}
const alertStatusOptions: { value: IssuerAlertStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'resolved', label: 'Resolved' },
]

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function computeRisk(certificate: CertificateRecord) {
  let score = 0
  if (certificate.registrationStatus === 'failed') score += 45
  if (certificate.status === 'registration_failed') score += 40
  if (certificate.revocationStatus === 'failed') score += 20
  if (certificate.status === 'revoked') score += 30
  if (!certificate.blockchainTxHash && certificate.registrationStatus !== 'not_submitted' && certificate.registrationStatus !== 'failed') score += 15
  if (certificate.revocationReason?.toLowerCase().includes('fraud')) score += 25
  return Math.min(score, 100)
}

function buildCertificateFlags(certificate: CertificateRecord): FraudFlag[] {
  const flags: FraudFlag[] = []
  if (certificate.registrationStatus === 'failed' || certificate.status === 'registration_failed') {
    flags.push({ kind: 'blockchain', text: 'Blockchain registration failed' })
  }
  if (certificate.status === 'revoked') {
    flags.push({ kind: 'revoked', text: certificate.revocationReason ? `Revoked: ${certificate.revocationReason}` : 'Certificate revoked' })
  }
  if (certificate.revocationStatus === 'failed') flags.push({ kind: 'failed', text: 'Revocation blockchain submission failed' })
  if (!certificate.blockchainTxHash && certificate.registrationStatus !== 'not_submitted' && certificate.registrationStatus !== 'failed') {
    flags.push({ kind: 'warning', text: 'No blockchain transaction hash recorded' })
  }
  return flags
}

function toCertificateAlert(certificate: CertificateRecord): FraudAlert {
  const risk = computeRisk(certificate)
  return {
    id: `cert:${certificate.id}`,
    source: 'system',
    certificateId: certificate.certificateId,
    studentName: certificate.studentName,
    title: certificate.title,
    course: certificate.course,
    risk,
    riskLevel: risk >= 70 ? 'High' : risk >= 35 ? 'Medium' : 'Low',
    status: certificate.status === 'revoked' && certificate.revocationStatus === 'confirmed' ? 'Resolved' : 'Needs Review',
    flags: buildCertificateFlags(certificate),
    issuedAt: certificate.issuedAt ?? certificate.issueDate,
    registrationStatus: certificate.registrationStatus,
    revocationStatus: certificate.revocationStatus,
    revocationReason: certificate.revocationReason,
    blockchainTxHash: certificate.blockchainTxHash,
    blockchainNetwork: certificate.blockchainNetwork,
    blockchainBlockNumber: certificate.blockchainBlockNumber,
  }
}

function toVerifierAlert(report: VerificationReportSummary): FraudAlert {
  const risk = report.riskScore ?? (
    report.overallOutcome === 'VERIFIED_TAMPERED' ? 85
      : report.overallOutcome === 'VERIFIED_AUTHENTIC' ? 0
        : 50
  )
  const flags: FraudFlag[] = [{ kind: 'verifier', text: report.overallOutcome.replaceAll('_', ' ') }]
  if (report.verifierNote?.trim()) flags.push({ kind: 'warning', text: report.verifierNote.trim() })
  return {
    id: `report:${report.id}`,
    source: 'verifier',
    reportId: report.id,
    reportRef: report.reportRef,
    verifierName: report.verifierName ?? 'Verifier',
    verifierNote: report.verifierNote,
    overallOutcome: report.overallOutcome,
    issuerStatus: report.issuerStatus,
    certificateId: report.certificateId ?? report.reportRef,
    studentName: report.studentName ?? 'Unknown holder',
    title: report.certificateTitle ?? 'Verifier-submitted report',
    course: report.verifierName ? `Sent by ${report.verifierName}` : 'Verifier report',
    risk,
    riskLevel: risk >= 65 ? 'High' : risk >= 35 ? 'Medium' : 'Low',
    status: report.issuerStatus === 'resolved' ? 'Resolved' : 'Needs Review',
    flags,
    issuedAt: report.sentToIssuerAt ?? report.createdAt,
    registrationStatus: 'confirmed',
    revocationStatus: 'not_submitted',
    revocationReason: null,
    blockchainTxHash: null,
    blockchainNetwork: null,
    blockchainBlockNumber: null,
  }
}

function isFlagged(certificate: CertificateRecord) {
  return certificate.registrationStatus === 'failed' ||
    certificate.status === 'registration_failed' ||
    certificate.status === 'revoked' ||
    certificate.revocationStatus === 'failed'
}

export default function FraudAlerts() {
  const requireToken = useApiToken()
  const fetchAlerts = useCallback(async (token: string) => {
    const [failed, revoked, pending, verifierReports] = await Promise.all([
      listCertificates(token, { search: '', status: 'registration_failed', page: 1, pageSize: 500 }),
      listCertificates(token, { search: '', status: 'revoked', page: 1, pageSize: 500 }),
      listCertificates(token, { search: '', status: 'revocation_pending', page: 1, pageSize: 500 }),
      listIssuerVerifierAlerts(token),
    ])
    const seen = new Set<string>()
    const certificateAlerts: FraudAlert[] = []
    for (const certificate of [...failed.certificates, ...revoked.certificates, ...pending.certificates]) {
      if (!seen.has(certificate.certificateId) && isFlagged(certificate)) {
        seen.add(certificate.certificateId)
        certificateAlerts.push(toCertificateAlert(certificate))
      }
    }
    return [...verifierReports.map(toVerifierAlert), ...certificateAlerts].sort((a, b) => b.risk - a.risk)
  }, [])
  const { data, loading, error, reload } = useApiQuery(fetchAlerts, 'Fraud alerts could not be loaded.')
  const alerts = useMemo(() => data ?? [], [data])
  const [tab, setTab] = useState<Tab>('All')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyReport, setBusyReport] = useState<number | null>(null)
  const [reportDetail, setReportDetail] = useState<VerificationReportDetail | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState('')
  const [reportRetry, setReportRetry] = useState(0)
  const selected = alerts.find(alert => alert.id === selectedId) ?? null
  const reportId = selected?.source === 'verifier' ? selected.reportId ?? null : null

  useEffect(() => {
    if (reportId === null) return
    let active = true
    void (async () => {
      try {
        const detail = await getVerificationReportDetail(await requireToken(), reportId)
        if (active) setReportDetail(detail)
      } catch (loadError) {
        if (active) setReportError(loadError instanceof Error ? loadError.message : 'The verification report could not be loaded.')
      } finally {
        if (active) setReportLoading(false)
      }
    })()
    return () => { active = false }
  }, [reportId, reportRetry, requireToken])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return alerts.filter(alert => {
      const matchesTab = tab === 'All' ? true
        : tab === 'Resolved' ? alert.status === 'Resolved'
          : alert.riskLevel === tab.replace(' Risk', '')
      const matchesSearch = !query ||
        alert.certificateId.toLowerCase().includes(query) ||
        (alert.reportRef?.toLowerCase().includes(query) ?? false) ||
        (alert.verifierName?.toLowerCase().includes(query) ?? false) ||
        (alert.verifierNote?.toLowerCase().includes(query) ?? false) ||
        alert.studentName.toLowerCase().includes(query) ||
        alert.title.toLowerCase().includes(query) ||
        alert.course.toLowerCase().includes(query)
      return matchesTab && matchesSearch
    })
  }, [alerts, search, tab])

  const counts = useMemo(() => ({
    total: alerts.length,
    high: alerts.filter(alert => alert.riskLevel === 'High').length,
    medium: alerts.filter(alert => alert.riskLevel === 'Medium').length,
    low: alerts.filter(alert => alert.riskLevel === 'Low').length,
    resolved: alerts.filter(alert => alert.status === 'Resolved').length,
  }), [alerts])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const selectedIndex = filtered.findIndex(alert => alert.id === selectedId)

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  const selectTab = (next: Tab) => { setTab(next); setPage(1) }
  const openAlert = (alert: FraudAlert) => {
    setSelectedId(alert.id)
    setActionError('')
    setNotice('')
    if (alert.source === 'verifier') {
      setReportDetail(null)
      setReportError('')
      setReportLoading(true)
    }
  }

  const updateAlertStatus = async (issuerStatus: IssuerAlertStatus) => {
    if (reportId === null || busyReport !== null) return
    setBusyReport(reportId)
    setActionError('')
    setNotice('')
    try {
      const updated = await updateIssuerVerifierAlertStatus(await requireToken(), reportId, issuerStatus)
      setReportDetail(current => current ? { ...current, issuerStatus: updated.issuerStatus } : current)
      setNotice(`Verifier alert marked ${issuerStatus}.`)
      await reload()
    } catch (updateError) {
      setActionError(updateError instanceof Error ? updateError.message : 'The verifier alert status could not be updated.')
    } finally {
      setBusyReport(null)
    }
  }

  const retryReport = () => {
    setReportDetail(null)
    setReportError('')
    setReportLoading(true)
    setReportRetry(value => value + 1)
  }

  const closeDetails = () => {
    if (busyReport !== null) return
    setSelectedId(null)
    setReportDetail(null)
    setReportError('')
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <View>
          <Text style={{ fontSize: 24, fontWeight: '700', color: H.navy }}>Fraud &amp; Alerts</Text>
          <Text style={[is.cardDesc, { marginTop: 4 }]}>Review certificate integrity flags and verifier-reported alerts.</Text>
        </View>
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{error}</Banner>
            <Button small variant="outline" label="Retry loading alerts" onPress={() => void reload()} />
          </View>
        ) : null}
        <TileGrid>
          <SummaryTile label="Total flagged" value={counts.total} icon="pulse-outline" tone="blue" active={tab === 'All'} onPress={() => selectTab('All')} />
          <SummaryTile label="High risk" value={counts.high} icon="shield-outline" tone="rose" active={tab === 'High Risk'} onPress={() => selectTab('High Risk')} />
          <SummaryTile label="Medium risk" value={counts.medium} icon="warning-outline" tone="amber" active={tab === 'Medium Risk'} onPress={() => selectTab('Medium Risk')} />
          <SummaryTile label="Low risk" value={counts.low} icon="shield-checkmark-outline" tone="green" active={tab === 'Low Risk'} onPress={() => selectTab('Low Risk')} />
          <SummaryTile label="Resolved" value={counts.resolved} icon="checkmark-circle-outline" tone="blue" active={tab === 'Resolved'} onPress={() => selectTab('Resolved')} />
        </TileGrid>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {TABS.map(item => <Chip key={item} label={item} rounded="md" active={tab === item} onPress={() => selectTab(item)} />)}
        </ScrollView>
        <SearchBar value={search} onChangeText={value => { setSearch(value); setPage(1) }}
          placeholder="Search student, certificate, course or verifier…" right={
            <IconButton icon="refresh" label="Refresh" disabled={loading} onPress={() => void reload()} />
          } />
        {loading && !data ? <ActivityIndicator color={H.brand} /> : null}
        {!loading && !error && filtered.length === 0 ? (
          <EmptyState>No alerts found. {search.trim() ? 'Try a different search term.' : 'No flagged certificates or verifier reports in this category.'}</EmptyState>
        ) : null}
        {visible.length > 0 ? (
          <View style={is.listCard}>
            {visible.map((alert, index) => (
              <Pressable key={alert.id} onPress={() => openAlert(alert)} accessibilityRole="button"
                style={({ pressed }) => [is.listRow, index === 0 && { borderTopWidth: 0 }, pressed && { backgroundColor: H.softBlue }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={is.rowTitle}>{alert.studentName}</Text>
                      {alert.source === 'verifier' ? <StatusPill label="Verifier" tone="blue" /> : null}
                    </View>
                    <Text style={is.rowSub}>{alert.title}</Text>
                  </View>
                  <StatusPill label={alert.riskLevel} tone={riskTone[alert.riskLevel]} bordered />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.mono, { flexShrink: 1 }]}>{alert.certificateId}</Text>
                  <Text style={[is.rowMeta, { fontWeight: '700', color: riskColor[alert.riskLevel] }]}>{alert.risk}/100</Text>
                </View>
                <View style={s.bar}><View style={[s.barFill, { width: `${alert.risk}%`, backgroundColor: riskColor[alert.riskLevel] }]} /></View>
                <View style={s.flags}>
                  {alert.flags.slice(0, 2).map(flag => <Flag key={flag.text} kind={flag.kind} text={flag.text.length > 26 ? `${flag.text.slice(0, 26)}…` : flag.text} />)}
                  {alert.flags.length > 2 ? <Text style={is.rowMeta}>+{alert.flags.length - 2}</Text> : null}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowMeta, { flexShrink: 1 }]}>{alert.reportRef ? `${alert.reportRef} · ` : ''}{formatDate(alert.issuedAt)}</Text>
                  <StatusPill label={alert.status} tone={alert.status === 'Resolved' ? 'green' : 'amber'} />
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
        <Pagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} noun="alerts" onChange={setPage} />
        <Text style={[is.rowMeta, { textAlign: 'center' }]}>Certificate alerts use the website risk rules; verifier reports are included from the issuer review queue.</Text>
      </HolderScreen>

      <Dialog
        visible={!!selected}
        onClose={closeDetails}
        title={selected?.studentName ?? ''}
        subtitle={selected ? `${selected.title} · ${selected.course}` : undefined}
      >
        {selected?.source === 'system' ? (
          <CertificateAlertDetail
            alert={selected}
            hasPrev={selectedIndex > 0}
            hasNext={selectedIndex >= 0 && selectedIndex < filtered.length - 1}
            onPrev={() => { if (selectedIndex > 0) openAlert(filtered[selectedIndex - 1]) }}
            onNext={() => { if (selectedIndex >= 0 && selectedIndex < filtered.length - 1) openAlert(filtered[selectedIndex + 1]) }}
            onClose={closeDetails}
          />
        ) : selected?.source === 'verifier' ? (
          <VerifierAlertDetail
            alert={selected}
            detail={reportDetail}
            loading={reportLoading}
            error={reportError}
            actionError={actionError}
            busy={busyReport === selected.reportId}
            onRetry={retryReport}
            onStatusChange={statusValue => void updateAlertStatus(statusValue)}
          />
        ) : null}
      </Dialog>
    </View>
  )
}

function Flag({ kind, text }: { kind: FlagKind; text: string }) {
  const severe = kind === 'blockchain' || kind === 'revoked'
  return (
    <View style={[s.flag, { backgroundColor: severe ? H.roseBg : H.amberBg }]}>
      <Ionicons name={flagIcon[kind]} size={12} color={severe ? H.rose : H.amber} />
      <Text style={[s.flagText, { color: severe ? H.roseDark : H.amberText }]}>{text}</Text>
    </View>
  )
}

function CertificateAlertDetail({ alert, hasPrev, hasNext, onPrev, onNext, onClose }: {
  alert: FraudAlert
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
}) {
  const router = useRouter()
  const checks = [
    { label: 'Blockchain registration', pass: alert.registrationStatus === 'confirmed', detail: alert.registrationStatus === 'confirmed' ? 'Confirmed on-chain' : alert.registrationStatus === 'failed' ? 'Registration failed' : 'Pending / not submitted' },
    { label: 'Transaction hash', pass: !!alert.blockchainTxHash, detail: alert.blockchainTxHash ? `${alert.blockchainTxHash.slice(0, 14)}…${alert.blockchainTxHash.slice(-8)}` : 'No transaction hash recorded' },
    { label: 'Revocation status', pass: alert.revocationReason === null, detail: alert.revocationReason ?? 'Not revoked' },
    { label: 'Blockchain network', pass: !!alert.blockchainNetwork, detail: alert.blockchainNetwork ?? 'Not recorded' },
  ]
  const passed = checks.filter(check => check.pass).length
  const timeline = [
    { label: 'Certificate issued', done: true, detail: formatDate(alert.issuedAt) },
    { label: 'Blockchain registration', done: alert.registrationStatus === 'confirmed', detail: alert.registrationStatus.replaceAll('_', ' ') },
    { label: 'Flag detected', done: alert.flags.length > 0, detail: `${alert.flags.length} issue(s) found` },
    { label: 'Revocation submitted', done: alert.revocationStatus === 'submitted' || alert.revocationStatus === 'confirmed', detail: alert.revocationStatus.replaceAll('_', ' ') },
    { label: 'Resolved', done: alert.status === 'Resolved', detail: alert.status === 'Resolved' ? 'Confirmed on-chain' : 'Pending' },
  ]
  const navigate = (path: '/(issuer)/revocations' | '/(issuer)/certificates') => {
    onClose()
    router.navigate(path)
  }
  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <StatusPill label={alert.status} tone={alert.status === 'Resolved' ? 'green' : 'amber'} bordered />
        <View style={{ flex: 1 }} />
        <IconButton icon="chevron-back" label="Previous alert" disabled={!hasPrev} onPress={onPrev} />
        <IconButton icon="chevron-forward" label="Next alert" disabled={!hasNext} onPress={onNext} />
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={s.sectionTitle}>Risk score</Text>
          <Text style={[s.score, { color: riskColor[alert.riskLevel] }]}>{alert.risk}<Text style={is.rowMeta}>/100</Text></Text>
        </View>
        <View style={s.bar}><View style={[s.barFill, { width: `${alert.risk}%`, backgroundColor: riskColor[alert.riskLevel] }]} /></View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={is.rowMeta}>Low</Text><Text style={is.rowMeta}>Medium</Text><Text style={is.rowMeta}>High</Text></View>
      </View>
      <View style={is.softBox}>
        <Text style={s.label}>Certificate</Text>
        <Text style={is.mono} selectable>{alert.certificateId}</Text>
        <Text style={is.rowMeta}>Issued {formatDate(alert.issuedAt)}</Text>
        {alert.blockchainNetwork ? <Text style={is.rowMeta}>Network: {alert.blockchainNetwork}</Text> : null}
        {alert.blockchainBlockNumber ? <Text style={is.rowMeta}>Block: #{alert.blockchainBlockNumber}</Text> : null}
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="pulse-outline" size={14} color={H.muted} />
          <Text style={[s.sectionTitle, { flex: 1 }]}>Integrity checks</Text>
          <StatusPill label={`${passed}/${checks.length} passed`} tone={passed === checks.length ? 'green' : 'red'} />
        </View>
        {checks.map(check => (
          <View key={check.label} style={s.check}>
            <Ionicons name={check.pass ? 'shield-checkmark' : 'shield-outline'} size={16} color={check.pass ? '#059669' : H.rose} />
            <View style={{ flex: 1 }}>
              <Text style={is.rowTitle}>{check.label}</Text>
              <Text style={[is.rowMeta, { color: check.pass ? '#059669' : H.rose }]}>{check.detail}</Text>
            </View>
          </View>
        ))}
      </View>
      <View style={{ gap: 8 }}>
        <Text style={s.sectionTitle}>Detected flags ({alert.flags.length})</Text>
        {alert.flags.length ? <View style={s.flags}>{alert.flags.map(flag => <Flag key={flag.text} kind={flag.kind} text={flag.text} />)}</View> : <Text style={is.rowMeta}>No flags recorded.</Text>}
      </View>
      <View style={{ gap: 8 }}><Text style={s.sectionTitle}>Timeline</Text><StepList steps={timeline} /></View>
      <View style={is.actions}>
        <Button small icon="open-outline" label="Manage in Revocations" onPress={() => navigate('/(issuer)/revocations')} />
        <Button small variant="outline" icon="arrow-forward" label="View Certificates" onPress={() => navigate('/(issuer)/certificates')} />
      </View>
    </View>
  )
}

function VerifierAlertDetail({ alert, detail, loading, error, actionError, busy, onRetry, onStatusChange }: {
  alert: FraudAlert
  detail: VerificationReportDetail | null
  loading: boolean
  error: string
  actionError: string
  busy: boolean
  onRetry: () => void
  onStatusChange: (status: IssuerAlertStatus) => void
}) {
  const reasons = detail?.reportJson.reasons
  return (
    <View style={{ gap: 12 }}>
      <View style={is.softBox}>
        <Text style={is.rowMeta}>Verifier report · {alert.reportRef}</Text>
        <Text style={is.rowTitle}>{alert.overallOutcome?.replaceAll('_', ' ') ?? alert.title}</Text>
        <Text style={is.rowSub}>Verifier: {alert.verifierName ?? 'Verifier'}</Text>
        <Text style={is.rowMeta}>Risk score: {alert.risk}/100 · {alert.riskLevel}</Text>
        <Text style={is.rowMeta}>Reported {formatDate(alert.issuedAt)}</Text>
      </View>
      {alert.verifierNote ? <Banner tone="info">{alert.verifierNote}</Banner> : null}
      <SelectField<IssuerAlertStatus> label="Issuer alert status" value={alert.issuerStatus ?? 'open'}
        options={alertStatusOptions} disabled={busy} onChange={onStatusChange} />
      {busy ? <ActivityIndicator color={H.brand} /> : null}
      {actionError ? <Banner tone="error">{actionError}</Banner> : null}
      {loading ? <ActivityIndicator color={H.brand} /> : null}
      {error ? (
        <View style={{ gap: 8 }}>
          <Banner tone="error">{error}</Banner>
          <Button small variant="outline" label="Retry report details" onPress={onRetry} />
        </View>
      ) : null}
      {detail ? (
        <>
          <View style={{ gap: 8 }}>
            <Text style={is.cardTitle}>Report metadata</Text>
            <DetailLine label="Certificate ID" value={detail.certificateId ?? '—'} />
            <DetailLine label="Verification mode" value={detail.verificationMode.replaceAll('_', ' ')} />
            <DetailLine label="Authenticity score" value={detail.authenticityScore === null ? '—' : `${detail.authenticityScore}/100`} />
            <DetailLine label="Fraud risk score" value={detail.riskScore === null ? '—' : `${detail.riskScore}/100`} />
            <DetailLine label="Institution" value={detail.institutionName ?? '—'} />
            <DetailLine label="Verifier" value={`${detail.verifierName} · ${detail.verifierEmail}`} />
          </View>
          {Array.isArray(reasons) && reasons.length > 0 ? (
            <View style={is.softBox}>
              <Text style={is.cardTitle}>Verification findings</Text>
              {reasons.map((reason, index) => <Text key={index} style={is.rowSub}>• {String(reason)}</Text>)}
            </View>
          ) : null}
          <View style={is.softBox}>
            <Text style={is.cardTitle}>Full verification report</Text>
            <Text selectable style={{ fontFamily: 'monospace', fontSize: 11, color: H.text2 }}>
              {JSON.stringify(detail.reportJson, null, 2)}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  )
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={is.rowMeta}>{label}</Text>
      <Text style={is.rowSub} selectable>{value}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  bar: { height: 6, borderRadius: 3, backgroundColor: H.divider, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  flags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  flag: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  flagText: { flexShrink: 1, fontSize: 11, fontWeight: '600' },
  sectionTitle: { fontSize: 13.5, fontWeight: '700', color: H.navy },
  score: { fontSize: 22, fontWeight: '800' },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: H.muted3, textTransform: 'uppercase' },
  check: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 4 },
})

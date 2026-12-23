import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Button, Chip, EmptyState, HolderScreen, PageTitle, StatusPill, type IconName, type Tone } from '@/components/dashboard/ui'
import { IconButton, Pagination, SearchBar, StepList, SummaryTile, TileGrid, issuerStyles as is, paginate } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDate, type CertificateRecord } from '@/data/issuerMockData'

type RiskLevel = 'High' | 'Medium' | 'Low'
type FlagKind = 'blockchain' | 'revoked' | 'failed' | 'warning'
type FraudAlert = CertificateRecord & { risk: number; riskLevel: RiskLevel; alertStatus: 'Needs Review' | 'Resolved'; flags: { kind: FlagKind; text: string }[] }
const TABS = ['All', 'High Risk', 'Medium Risk', 'Low Risk', 'Resolved'] as const
type Tab = (typeof TABS)[number]
const PAGE_SIZE = 25

// ── Risk engine (same rules as the website's fraud&alerts) ──
function computeRisk(c: CertificateRecord) {
  let score = 0
  if (c.registrationStatus === 'failed') score += 45
  if (c.status === 'registration_failed') score += 40
  if (c.revocationStatus === 'failed') score += 20
  if (c.status === 'revoked') score += 30
  if (!c.blockchainTxHash && c.registrationStatus !== 'not_submitted' && c.registrationStatus !== 'failed') score += 15
  if (c.revocationReason?.toLowerCase().includes('fraud')) score += 25
  return Math.min(score, 100)
}
function buildFlags(c: CertificateRecord): FraudAlert['flags'] {
  const flags: FraudAlert['flags'] = []
  if (c.registrationStatus === 'failed' || c.status === 'registration_failed') flags.push({ kind: 'blockchain', text: 'Blockchain registration failed' })
  if (c.status === 'revoked') flags.push({ kind: 'revoked', text: c.revocationReason ? `Revoked: ${c.revocationReason}` : 'Certificate revoked' })
  if (c.revocationStatus === 'failed') flags.push({ kind: 'failed', text: 'Revocation blockchain submission failed' })
  if (!c.blockchainTxHash && c.registrationStatus !== 'not_submitted' && c.registrationStatus !== 'failed') flags.push({ kind: 'warning', text: 'No blockchain transaction hash recorded' })
  return flags
}
const isFlagged = (c: CertificateRecord) => c.registrationStatus === 'failed' || c.status === 'registration_failed' || c.status === 'revoked' || c.revocationStatus === 'failed'
function toAlert(c: CertificateRecord): FraudAlert {
  const risk = computeRisk(c)
  return {
    ...c,
    risk,
    riskLevel: risk >= 70 ? 'High' : risk >= 35 ? 'Medium' : 'Low',
    alertStatus: c.status === 'revoked' && c.revocationStatus === 'confirmed' ? 'Resolved' : 'Needs Review',
    flags: buildFlags(c),
  }
}

const riskColor: Record<RiskLevel, string> = { High: H.rose, Medium: '#F59E0B', Low: '#10B981' }
const riskTone: Record<RiskLevel, Tone> = { High: 'red', Medium: 'amber', Low: 'green' }
const flagIcon: Record<FlagKind, IconName> = { blockchain: 'link-outline', revoked: 'shield-outline', failed: 'ban-outline', warning: 'warning-outline' }

/** Website Fraud & Alerts: flagged certificates scored by risk, with a detail modal. */
export default function FraudAlerts() {
  const { certificates } = useIssuerStore()
  const [tab, setTab] = useState<Tab>('All')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const alerts = useMemo(() => certificates.filter(isFlagged).map(toAlert).sort((a, b) => b.risk - a.risk), [certificates])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return alerts.filter(a =>
      (tab === 'All' || (tab === 'Resolved' ? a.alertStatus === 'Resolved' : a.riskLevel === tab.replace(' Risk', ''))) &&
      (!q || [a.certificateId, a.studentName, a.title, a.course].some(v => v.toLowerCase().includes(q))))
  }, [alerts, search, tab])
  const counts = {
    total: alerts.length,
    high: alerts.filter(a => a.riskLevel === 'High').length,
    medium: alerts.filter(a => a.riskLevel === 'Medium').length,
    low: alerts.filter(a => a.riskLevel === 'Low').length,
    resolved: alerts.filter(a => a.alertStatus === 'Resolved').length,
  }
  const selectTab = (t: Tab) => { setTab(t); setPage(1) }
  const index = filtered.findIndex(a => a.certificateId === selectedId)
  const selected = index >= 0 ? filtered[index] : null

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageTitle title="Fraud & Alerts" subtitle="Certificates flagged by blockchain registration failures, revocations and integrity anomalies." />
        <TileGrid>
          <SummaryTile label="Total flagged" value={counts.total} icon="pulse-outline" tone="blue" active={tab === 'All'} onPress={() => selectTab('All')} />
          <SummaryTile label="High risk" value={counts.high} icon="shield-outline" tone="rose" active={tab === 'High Risk'} onPress={() => selectTab('High Risk')} />
          <SummaryTile label="Medium risk" value={counts.medium} icon="warning-outline" tone="amber" active={tab === 'Medium Risk'} onPress={() => selectTab('Medium Risk')} />
          <SummaryTile label="Low risk" value={counts.low} icon="shield-checkmark-outline" tone="green" active={tab === 'Low Risk'} onPress={() => selectTab('Low Risk')} />
          <SummaryTile label="Resolved" value={counts.resolved} icon="checkmark-circle-outline" tone="blue" active={tab === 'Resolved'} onPress={() => selectTab('Resolved')} />
        </TileGrid>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {TABS.map(t => <Chip key={t} label={t} rounded="md" active={tab === t} onPress={() => selectTab(t)} />)}
        </ScrollView>
        <SearchBar value={search} onChangeText={v => { setSearch(v); setPage(1) }} placeholder="Search student, certificate, course…"
          right={<IconButton icon="refresh" label="Refresh" disabled={refreshing} onPress={() => { setRefreshing(true); setTimeout(() => setRefreshing(false), 700) }} />} />

        {filtered.length === 0 ? (
          <EmptyState>No alerts found. {search.trim() ? 'Try a different search term.' : 'No flagged certificates in this category.'}</EmptyState>
        ) : (
          <View style={is.listCard}>
            {paginate(filtered, page, PAGE_SIZE).map((a, i) => (
              <Pressable key={a.certificateId} onPress={() => setSelectedId(a.certificateId)} accessibilityRole="button"
                style={({ pressed }) => [is.listRow, i === 0 && { borderTopWidth: 0 }, pressed && { backgroundColor: H.softBlue }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={is.rowTitle}>{a.studentName}</Text>
                    <Text style={is.rowSub}>{a.title}</Text>
                  </View>
                  <StatusPill label={a.riskLevel} tone={riskTone[a.riskLevel]} bordered />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.mono, { flexShrink: 1 }]}>{a.certificateId}</Text>
                  <Text style={[is.rowMeta, { fontWeight: '700', color: riskColor[a.riskLevel] }]}>{a.risk}/100</Text>
                </View>
                <View style={s.bar}><View style={[s.barFill, { width: `${a.risk}%`, backgroundColor: riskColor[a.riskLevel] }]} /></View>
                <View style={s.flags}>
                  {a.flags.slice(0, 2).map(f => <Flag key={f.text} kind={f.kind} text={f.text.length > 26 ? `${f.text.slice(0, 26)}…` : f.text} />)}
                  {a.flags.length > 2 ? <Text style={is.rowMeta}>+{a.flags.length - 2}</Text> : null}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowMeta, { flexShrink: 1 }]}>Issued {formatDate(a.issuedAt ?? a.issueDate)}</Text>
                  <StatusPill label={a.alertStatus} tone={a.alertStatus === 'Resolved' ? 'green' : 'amber'} />
                </View>
              </Pressable>
            ))}
          </View>
        )}
        {filtered.length > PAGE_SIZE ? <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} noun="alerts" onChange={setPage} /> : null}
        <Text style={[is.rowMeta, { textAlign: 'center' }]}>
          Alerts are derived from blockchain registration failures, revocations, and integrity anomalies in your issued certificates.
        </Text>
      </HolderScreen>

      <Dialog visible={!!selected} onClose={() => setSelectedId(null)} title={selected?.studentName ?? ''} subtitle={selected ? `${selected.title} · ${selected.course}` : undefined}>
        {selected ? (
          <AlertDetail
            alert={selected}
            hasPrev={index > 0}
            hasNext={index < filtered.length - 1}
            onPrev={() => setSelectedId(filtered[index - 1].certificateId)}
            onNext={() => setSelectedId(filtered[index + 1].certificateId)}
            onClose={() => setSelectedId(null)}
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

function AlertDetail({ alert, hasPrev, hasNext, onPrev, onNext, onClose }: { alert: FraudAlert; hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void; onClose: () => void }) {
  const router = useRouter()
  const checks = [
    { label: 'Blockchain registration', pass: alert.registrationStatus === 'confirmed', detail: alert.registrationStatus === 'confirmed' ? 'Confirmed on-chain' : alert.registrationStatus === 'failed' ? 'Registration failed' : 'Pending / not submitted' },
    { label: 'Transaction hash', pass: !!alert.blockchainTxHash, detail: alert.blockchainTxHash ? `${alert.blockchainTxHash.slice(0, 14)}…${alert.blockchainTxHash.slice(-8)}` : 'No transaction hash recorded' },
    { label: 'Revocation status', pass: alert.revocationReason === null, detail: alert.revocationReason ?? 'Not revoked' },
    { label: 'Blockchain network', pass: !!alert.blockchainNetwork, detail: alert.blockchainNetwork ?? 'Not recorded' },
  ]
  const passed = checks.filter(c => c.pass).length
  const timeline = [
    { label: 'Certificate issued', done: true, detail: formatDate(alert.issuedAt ?? alert.issueDate) },
    { label: 'Blockchain registration', done: alert.registrationStatus === 'confirmed', detail: alert.registrationStatus.replaceAll('_', ' ') },
    { label: 'Flag detected', done: alert.flags.length > 0, detail: alert.flags.length > 0 ? `${alert.flags.length} issue(s) found` : 'No flags' },
    { label: 'Revocation submitted', done: alert.revocationStatus === 'submitted' || alert.revocationStatus === 'confirmed', detail: alert.revocationStatus.replaceAll('_', ' ') },
    { label: 'Resolved', done: alert.alertStatus === 'Resolved', detail: alert.alertStatus === 'Resolved' ? 'Confirmed on-chain' : 'Pending' },
  ]
  const go = (href: '/(issuer)/revocations' | '/(issuer)/certificates') => { onClose(); router.navigate(href) }

  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <StatusPill label={alert.alertStatus} tone={alert.alertStatus === 'Resolved' ? 'green' : 'amber'} bordered />
        <View style={{ flex: 1 }} />
        <IconButton icon="chevron-back" label="Previous alert" disabled={!hasPrev} onPress={onPrev} />
        <IconButton icon="chevron-forward" label="Next alert" disabled={!hasNext} onPress={onNext} />
      </View>

      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={s.sectionTitle}>Risk Score</Text>
          <Text style={[s.score, { color: riskColor[alert.riskLevel] }]}>{alert.risk}<Text style={is.rowMeta}>/100</Text></Text>
        </View>
        <View style={s.bar}><View style={[s.barFill, { width: `${alert.risk}%`, backgroundColor: riskColor[alert.riskLevel] }]} /></View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={is.rowMeta}>Low</Text><Text style={is.rowMeta}>Medium</Text><Text style={is.rowMeta}>High</Text>
        </View>
      </View>

      <View style={is.softBox}>
        <Text style={s.label}>CERTIFICATE</Text>
        <Text style={is.mono} selectable>{alert.certificateId}</Text>
        <Text style={is.rowMeta}>Issued {formatDate(alert.issuedAt ?? alert.issueDate)}</Text>
        {alert.blockchainNetwork ? <Text style={is.rowMeta}>Network: {alert.blockchainNetwork}</Text> : null}
        {alert.blockchainBlockNumber ? <Text style={is.rowMeta}>Block: #{alert.blockchainBlockNumber}</Text> : null}
      </View>

      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="pulse-outline" size={14} color={H.muted} />
          <Text style={[s.sectionTitle, { flex: 1 }]}>Integrity checks</Text>
          <StatusPill label={`${passed}/${checks.length} passed`} tone={passed === checks.length ? 'green' : 'red'} />
        </View>
        {checks.map(c => (
          <View key={c.label} style={s.check}>
            <Ionicons name={c.pass ? 'shield-checkmark' : 'shield-outline'} size={16} color={c.pass ? '#059669' : H.rose} />
            <View style={{ flex: 1 }}>
              <Text style={is.rowTitle}>{c.label}</Text>
              <Text style={[is.rowMeta, { color: c.pass ? '#059669' : H.rose }]} numberOfLines={2}>{c.detail}</Text>
            </View>
          </View>
        ))}
      </View>

      {alert.flags.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Text style={s.sectionTitle}>Detected flags ({alert.flags.length})</Text>
          <View style={s.flags}>{alert.flags.map(f => <Flag key={f.text} kind={f.kind} text={f.text} />)}</View>
        </View>
      ) : null}

      <View style={{ gap: 8 }}>
        <Text style={s.sectionTitle}>Timeline</Text>
        <StepList steps={timeline} />
      </View>

      <View style={is.actions}>
        <Button small icon="open-outline" label="Manage in Revocations" onPress={() => go('/(issuer)/revocations')} />
        <Button small variant="outline" icon="arrow-forward" label="View Certificate" onPress={() => go('/(issuer)/certificates')} />
      </View>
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
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: H.muted3 },
  check: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 4 },
})

/** Live saved verifier reports. */
import { useState } from 'react'
import { RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Banner, Button, HolderScreen } from '@/components/dashboard/ui'
import { SearchBar } from '@/components/issuer/ui'
import { matchesRecord } from '@/components/verifier/records'
import { Heading, Panel, VERIFICATION_STATUS, v } from '@/components/verifier/ui'
import type { VerificationHistoryItem } from '@/data/verifierMockData'
import { listVerifierReports, toggleVerifierReportSaved } from '@/lib/api/verification'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

function RecordInfo({ item }: { item: VerificationHistoryItem }) {
  return (
    <View style={s.info}>
      <Text style={v.recordTitle} numberOfLines={1}>{item.certificateType}</Text>
      <Text style={v.mono} numberOfLines={1}>{item.certificateId}</Text>
      <Text style={v.small} numberOfLines={1}>{item.holderName} · {item.institution}</Text>
    </View>
  )
}

export default function SavedCertificates() {
  const requireToken = useApiToken()
  const [search, setSearch] = useState('')
  const [actionError, setActionError] = useState('')
  const { data, loading, error, reload } = useApiQuery(
    token => listVerifierReports(token, { savedOnly: true, pageSize: 100 }).then(result => result.reports),
    'Could not load saved certificates.',
  )
  const saved: VerificationHistoryItem[] = (data ?? []).map(report => ({
    id: String(report.id),
    certificateId: report.certificateId ?? report.reportRef,
    certificateType: report.certificateTitle ?? report.overallOutcome.replaceAll('_', ' '),
    holderName: report.studentName ?? '—',
    institution: report.institutionName ?? '—',
    status: report.uiStatus,
    trustScore: report.authenticityScore ?? 0,
    verifiedAt: new Date(report.createdAt).toLocaleDateString(),
    method: report.verificationMode === 'ocr_document' ? 'upload' : report.verificationMode === 'qr_signed' ? 'qr' : 'id',
  }))
  const shown = saved.filter(item => matchesRecord(item, search))

  const remove = async (id: string) => {
    setActionError('')
    try {
      await toggleVerifierReportSaved(await requireToken(), Number(id), false)
      await reload()
      if (saved.length === 1) setSearch('')
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : 'Could not remove this saved report.')
    }
  }

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}>
      <Heading eyebrow="Saved" icon="bookmark-outline" title="Saved certificates" subtitle="Keep useful verification records easy to find." />
      {error || actionError ? <Banner tone="error">{actionError || error}</Banner> : null}

      <Panel>
        <View style={{ gap: 4 }}>
          <Text style={v.sectionTitle}>Your saved records</Text>
          <Text style={v.small}>{saved.length} saved</Text>
        </View>
        {saved.length ? <SearchBar value={search} onChangeText={setSearch} placeholder="Search saved" /> : null}
        {shown.map(item => {
          const status = VERIFICATION_STATUS[item.status]
          return (
            <View key={item.id} style={[v.record, { gap: 12 }]}>
              <View style={s.row}>
                <View style={s.icon}><Ionicons name="bookmark" size={18} color={H.brand} /></View>
                <RecordInfo item={item} />
              </View>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={[s.status, { color: status.color, backgroundColor: status.bg }]}>{status.label}</Text>
                <Button label="Remove" variant="ghost" small onPress={() => void remove(item.id)} />
              </View>
            </View>
          )
        })}
        {shown.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="bookmark-outline" size={24} color={H.muted3} />
            <Text style={s.emptyTitle}>{saved.length ? 'No matching records' : 'No saved certificates yet'}</Text>
            <Text style={[v.body, { textAlign: 'center' }]}>{saved.length ? 'Try another search.' : 'Save a verification report to keep it here.'}</Text>
          </View>
        ) : null}
      </Panel>

    </HolderScreen>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  info: { flex: 1, minWidth: 0, gap: 2 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: H.soft, alignItems: 'center', justifyContent: 'center' },
  status: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, fontSize: 12, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 6, borderRadius: 16, backgroundColor: H.page, paddingHorizontal: 20, paddingVertical: 30 },
  emptyTitle: { marginTop: 4, fontSize: 15, fontWeight: '600', color: H.navy },
})

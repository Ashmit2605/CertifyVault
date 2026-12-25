import { useState } from 'react'
import { RefreshControl, Share, StyleSheet, Text, View } from 'react-native'
import { H } from '@/constants/dashboardTheme'
import { Banner, Button, HolderScreen } from '@/components/dashboard/ui'
import ActivityChart from '@/components/verifier/ActivityChart'
import StatsBar from '@/components/verifier/StatsBar'
import { Heading, Panel, v } from '@/components/verifier/ui'
import { getVerifierDashboard, listVerifierReports } from '@/lib/api/verification'
import { useApiQuery } from '@/lib/api/useApiQuery'

export default function VerifierReports() {
  const [error, setError] = useState('')
  const dashboardQuery = useApiQuery(token => getVerifierDashboard(token), 'Could not load verification reports.')
  const reportsQuery = useApiQuery(token => listVerifierReports(token, { pageSize: 100 }).then(result => result.reports), 'Could not load report rows.')
  const dashboard = dashboardQuery.data
  const stats = dashboard?.stats ?? { total: 0, verified: 0, review: 0, failed: 0 }
  const loading = dashboardQuery.loading || reportsQuery.loading
  const loadError = dashboardQuery.error || reportsQuery.error

  const exportReport = () => {
    setError('')
    const header = ['Report Ref', 'Certificate ID', 'Title', 'Student', 'Institution', 'Mode', 'Outcome', 'Authenticity Score', 'Risk Score', 'Shared With', 'Created At']
    const rows = (reportsQuery.data ?? []).map(item => [
      item.reportRef, item.certificateId ?? '', item.certificateTitle ?? '', item.studentName ?? '', item.institutionName ?? '',
      item.verificationMode, item.overallOutcome, item.authenticityScore ?? '', item.riskScore ?? '', item.sentTo, item.createdAt,
    ])
    const csv = [header, ...rows].map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')
    void Share.share({ title: 'certifyvault-verification-reports.csv', message: csv }).catch(() => setError('The report could not be shared.'))
  }

  const outcomes = [
    { label: 'Verified authentic', value: stats.verified, color: '#16A34A' },
    { label: 'Needs review', value: stats.review, color: '#D97706' },
    { label: 'Tampered or failed', value: stats.failed, color: '#DC2626' },
  ]

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { void dashboardQuery.reload(); void reportsQuery.reload() }} />}>
      <Heading eyebrow="Reports" icon="document-text-outline" title="Verification reports" subtitle="A clear view of your verification activity and outcomes." />
      <Button label="Export CSV" icon="download-outline" variant="outline" onPress={exportReport} style={{ alignSelf: 'flex-start' }} />
      {loadError || error ? <Banner tone="error">{error || loadError}</Banner> : null}
      <StatsBar stats={stats} />
      <ActivityChart data={dashboard?.activity ?? []} />
      <Panel>
        <View style={{ gap: 4 }}>
          <Text style={v.sectionTitle}>Outcome breakdown</Text>
          <Text style={v.small}>Based on {stats.total} total verifications</Text>
        </View>
        {outcomes.map(outcome => {
          const percentage = stats.total ? Math.round((outcome.value / stats.total) * 100) : 0
          return (
            <View key={outcome.label} style={{ gap: 8 }}>
              <View style={s.row}>
                <Text style={s.label}>{outcome.label}</Text>
                <Text style={s.value}>{outcome.value} <Text style={s.percent}>({percentage}%)</Text></Text>
              </View>
              <View style={s.track}><View style={[s.fill, { width: `${percentage}%`, backgroundColor: outcome.color }]} /></View>
            </View>
          )
        })}
      </Panel>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  label: { flexShrink: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 14, color: H.navy },
  value: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: H.navy },
  percent: { fontFamily: 'Figtree_500Medium', color: H.navMuted },
  track: { height: 10, borderRadius: 5, backgroundColor: H.soft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
})

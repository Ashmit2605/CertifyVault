/** Verification reports (website: /verifierdashboard/reports). */
import { useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import { H } from '@/constants/dashboardTheme'
import { Banner, Button, HolderScreen } from '@/components/dashboard/ui'
import ActivityChart from '@/components/verifier/ActivityChart'
import { buildCsv } from '@/components/verifier/credentialCheck'
import StatsBar from '@/components/verifier/StatsBar'
import { Heading, Panel, VERIFICATION_STATUS, v } from '@/components/verifier/ui'
import { MOCK_CHART_DATA, MOCK_HISTORY, MOCK_STATS } from '@/data/verifierMockData'

const OUTCOMES = (['verified', 'review', 'failed'] as const).map(status => ({
  label: VERIFICATION_STATUS[status].label,
  color: VERIFICATION_STATUS[status].color,
  value: MOCK_STATS[status],
  percentage: MOCK_STATS.total ? Math.round((MOCK_STATS[status] / MOCK_STATS.total) * 100) : 0,
}))

export default function VerifierReports() {
  const [error, setError] = useState('')

  const exportReport = () => {
    setError('')
    const csv = buildCsv([
      ['Certificate ID', 'Type', 'Holder', 'Institution', 'Status', 'Trust score', 'Verified at', 'Method'],
      ...MOCK_HISTORY.map(item => [
        item.certificateId, item.certificateType, item.holderName, item.institution,
        item.status, item.trustScore, item.verifiedAt, item.method,
      ]),
    ])
    Share.share({ title: 'certifyvault-verification-report.csv', message: csv })
      .catch(shareError => setError(shareError instanceof Error ? shareError.message : 'The report could not be shared.'))
  }

  return (
    <HolderScreen>
      <Heading eyebrow="Reports" icon="document-text-outline" title="Verification reports" subtitle="A clear view of your verification activity and outcomes." />
      <Button label="Export CSV" icon="download-outline" variant="outline" onPress={exportReport} style={{ alignSelf: 'flex-start' }} />
      {error ? <Banner tone="error">{error}</Banner> : null}

      <StatsBar stats={MOCK_STATS} />
      <ActivityChart data={MOCK_CHART_DATA} />

      <Panel>
        <View style={{ gap: 4 }}>
          <Text style={v.sectionTitle}>Outcome breakdown</Text>
          <Text style={v.small}>Based on {MOCK_STATS.total} total verifications</Text>
        </View>
        {OUTCOMES.map(outcome => (
          <View key={outcome.label} style={{ gap: 8 }}>
            <View style={s.row}>
              <Text style={s.label}>{outcome.label}</Text>
              <Text style={s.value}>{outcome.value} <Text style={s.percent}>({outcome.percentage}%)</Text></Text>
            </View>
            <View style={s.track}>
              <View style={[s.fill, { width: `${outcome.percentage}%`, backgroundColor: outcome.color }]} />
            </View>
          </View>
        ))}
        <Text style={v.footnote}>Report figures are currently based on the verifier dashboard’s sample data.</Text>
      </Panel>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  label: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: H.navy },
  value: { fontSize: 14, fontWeight: '700', color: H.navy },
  percent: { fontWeight: '500', color: H.navMuted },
  track: { height: 10, borderRadius: 5, backgroundColor: H.soft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
})

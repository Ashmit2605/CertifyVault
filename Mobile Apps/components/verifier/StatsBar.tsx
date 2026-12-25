import { StyleSheet, Text, View } from 'react-native'
import { H } from '@/constants/dashboardTheme'
import type { VerifierStats } from '@/data/verifierMockData'

export default function StatsBar({ stats }: { stats: VerifierStats }) {
  const items = [
    { label: 'Total Verifications', value: stats.total, color: H.navy },
    { label: 'Verified', value: stats.verified, color: '#16A34A' },
    { label: 'Needs Review', value: stats.review, color: '#D97706' },
    { label: 'Failed', value: stats.failed, color: '#DC2626' },
  ]
  return (
    <View style={s.grid}>
      {items.map(item => (
        <View key={item.label} style={s.card} accessible accessibilityLabel={`${item.label}: ${item.value}`}>
          <View style={s.row}>
            <Text style={s.label}>{item.label}</Text>
            <View style={[s.dot, { backgroundColor: item.color }]} />
          </View>
          <Text style={[s.value, { color: item.color }]}>{item.value}</Text>
        </View>
      ))}
    </View>
  )
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { flexGrow: 1, flexBasis: '45%', gap: 4, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: H.border, backgroundColor: '#FFFFFF' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  label: { flexShrink: 1, fontFamily: 'Figtree_500Medium', fontSize: 12, color: H.navMuted },
  dot: { width: 8, height: 8, borderRadius: 4 },
  value: { fontFamily: 'Figtree_800ExtraBold', fontSize: 24 },
})

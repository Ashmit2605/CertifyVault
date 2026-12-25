/** Weekly bar chart. Tapping a bar highlights it and shows its count (hover on the website). */
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { H } from '@/constants/dashboardTheme'

const BAR_HEIGHT = 84

export default function ActivityChart({ data }: { data: { day: string; count: number }[] }) {
  const [selected, setSelected] = useState<string | null>(null)
  const max = Math.max(1, ...data.map(d => d.count))
  const total = data.reduce((sum, d) => sum + d.count, 0)
  const active = data.find(d => d.day === selected)

  return (
    <View style={s.card}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Verification Activity</Text>
          <Text style={s.sub}>This week</Text>
        </View>
        <Text style={s.badge}>{active ? `${active.day}: ${active.count}` : `${total} total`}</Text>
      </View>
      <View style={s.chart}>
        {data.map(d => (
          <Pressable
            key={d.day}
            style={s.column}
            onPress={() => setSelected(current => (current === d.day ? null : d.day))}
            accessibilityRole="button"
            accessibilityState={{ selected: d.day === selected }}
            accessibilityLabel={`${d.day}, ${d.count} verifications`}
          >
            <View style={s.track}>
              <View style={[s.bar, { height: (d.count / max) * BAR_HEIGHT }, d.day === selected && { backgroundColor: H.brand }]} />
            </View>
            <Text style={s.day}>{d.day}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  card: { padding: 18, borderRadius: 24, borderWidth: 1, borderColor: H.border, backgroundColor: '#FFFFFF' },
  header: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  title: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: H.navy },
  sub: { marginTop: 2, fontSize: 12, color: H.navMuted },
  badge: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: H.blueBg, fontFamily: 'Figtree_600SemiBold', fontSize: 12, color: H.brand },
  chart: { flexDirection: 'row', gap: 8 },
  column: { flex: 1, alignItems: 'center', gap: 6 },
  track: { width: '100%', height: BAR_HEIGHT, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '100%', maxWidth: 32, borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: '#D5E3FF' },
  day: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: H.navMuted },
})

import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { Button, Card, HolderScreen, SectionLabel, type IconName } from '@/components/dashboard/ui'
import { SummaryTile, TileGrid, issuerStyles } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'

const PORTFOLIO_COLORS = { issued: '#10B981', pending: '#F59E0B', failed: '#F43F5E', revoked: '#64748B', other: '#CBD5E1' }

/** Website Overview: hero, certificate performance tiles, portfolio status and a CTA. */
export default function IssuerOverview() {
  const router = useRouter()
  const { stats } = useIssuerStore()

  const other = Math.max(0, stats.total - stats.issued - stats.pendingRegistration - stats.failedRegistration - stats.revoked)
  const segments = [
    { label: 'Issued', value: stats.issued, color: PORTFOLIO_COLORS.issued },
    { label: 'Pending', value: stats.pendingRegistration, color: PORTFOLIO_COLORS.pending },
    { label: 'Failed', value: stats.failedRegistration, color: PORTFOLIO_COLORS.failed },
    { label: 'Revoked', value: stats.revoked, color: PORTFOLIO_COLORS.revoked },
    { label: 'Other', value: other, color: PORTFOLIO_COLORS.other },
  ]
  const issuedShare = stats.total ? Math.round((stats.issued / stats.total) * 100) : 0

  return (
    <HolderScreen>
      <View style={s.hero}>
        <Text style={s.heroEyebrow}>ISSUER WORKSPACE</Text>
        <Text style={s.heroTitle}>Your credentials, at a glance</Text>
        <Text style={s.heroText}>Track certificate progress and keep your institution&apos;s credentials moving.</Text>
        <View style={s.heroActions}>
          <HeroButton label="Issue a certificate" icon="add" solid onPress={() => router.navigate('/(issuer)/issue')} />
          <HeroButton label="View certificates" onPress={() => router.navigate('/(issuer)/certificates')} />
        </View>
      </View>

      <View style={{ gap: 12 }}>
        <View>
          <SectionLabel>Certificate performance</SectionLabel>
          <Text style={s.caption}>Account totals</Text>
        </View>
        <TileGrid>
          <SummaryTile label="Total certificates" value={stats.total} icon="documents-outline" tone="blue" />
          <SummaryTile label="Issued" value={stats.issued} icon="checkmark-circle-outline" tone="green" />
          <SummaryTile label="Pending registration" value={stats.pendingRegistration} icon="time-outline" tone="amber" />
          <SummaryTile label="Registration failed" value={stats.failedRegistration} icon="alert-circle-outline" tone="rose" />
          <SummaryTile label="Revoked" value={stats.revoked} icon="ban-outline" tone="slate" />
          <SummaryTile label="Issued this month" value={stats.issuedThisMonth} icon="calendar-outline" tone="blue" />
        </TileGrid>
      </View>

      <Card style={{ gap: 16 }}>
        <View>
          <Text style={issuerStyles.cardTitle}>Portfolio status</Text>
          <Text style={issuerStyles.cardDesc}>How your {stats.total} certificates are distributed today.</Text>
        </View>
        <View style={s.stack} accessibilityLabel="Portfolio status chart">
          {stats.total === 0
            ? <View style={[s.stackPart, { flex: 1, backgroundColor: PORTFOLIO_COLORS.other }]} />
            : segments.filter(seg => seg.value > 0).map(seg => <View key={seg.label} style={[s.stackPart, { flex: seg.value, backgroundColor: seg.color }]} />)}
        </View>
        <View style={s.legend}>
          {segments.map(seg => (
            <View key={seg.label} style={s.legendRow}>
              <View style={[s.legendDot, { backgroundColor: seg.color }]} />
              <Text style={s.legendLabel}>{seg.label}</Text>
              <Text style={s.legendValue}>{seg.value}</Text>
            </View>
          ))}
        </View>
        <View style={s.shareBox}>
          <View style={s.shareHead}>
            <Text style={s.shareLabel}>Issued share</Text>
            <Text style={s.shareValue}>{issuedShare}%</Text>
          </View>
          <View style={s.track}><View style={[s.fill, { width: `${issuedShare}%` }]} /></View>
        </View>
      </Card>

      <Card style={{ gap: 12 }}>
        <Text style={issuerStyles.cardTitle}>Ready to manage your portfolio?</Text>
        <Text style={issuerStyles.cardDesc}>Review certificate records, retry blockchain registration and manage revocations.</Text>
        <Button label="Go to certificates" icon="arrow-forward" onPress={() => router.navigate('/(issuer)/certificates')} style={{ alignSelf: 'flex-start' }} />
      </Card>
    </HolderScreen>
  )
}

function HeroButton({ label, icon, solid, onPress }: { label: string; icon?: IconName; solid?: boolean; onPress: () => void }) {
  const color = solid ? H.brand : '#FFFFFF'
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.heroBtn, solid ? s.heroPrimary : s.heroSecondary, pressed && { opacity: 0.85 }]}>
      {icon ? <Ionicons name={icon} size={17} color={color} /> : null}
      <Text style={[s.heroBtnText, { color }]}>{label}</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  hero: { backgroundColor: H.brand, borderRadius: 20, padding: 22, gap: 8, overflow: 'hidden' },
  heroEyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1.8, color: 'rgba(255,255,255,0.75)' },
  heroTitle: { fontSize: 24, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
  heroText: { fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.85)' },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  heroBtn: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1 },
  heroBtnText: { fontSize: 14, fontWeight: '600' },
  heroPrimary: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  heroSecondary: { backgroundColor: 'transparent', borderColor: 'rgba(255,255,255,0.5)' },
  caption: { fontSize: 13, color: H.muted, marginTop: 2 },
  stack: { flexDirection: 'row', height: 16, borderRadius: 8, overflow: 'hidden', gap: 2 },
  stackPart: { height: '100%' },
  legend: { gap: 8 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { flex: 1, fontSize: 13.5, color: H.text2 },
  legendValue: { fontSize: 13.5, fontWeight: '700', color: H.navy },
  shareBox: { backgroundColor: H.softBlue, borderRadius: 12, padding: 14, gap: 10 },
  shareHead: { flexDirection: 'row', justifyContent: 'space-between' },
  shareLabel: { fontSize: 13, fontWeight: '600', color: H.muted },
  shareValue: { fontSize: 16, fontWeight: '800', color: H.navy },
  track: { height: 8, borderRadius: 4, backgroundColor: '#DCE6FB', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: '#10B981' },
})

/**
 * Issuer Overview (website: Components/IssuerDashComponents/Dashboard/Overview.tsx).
 * Sections, in website order: hero with quick actions, Certificate performance
 * stat cards, Portfolio status donut + Issued share card, and the
 * "Ready to manage your portfolio?" call to action. Numbers come from
 * GET /issuer/dashboard/stats, the endpoint the website uses, with the same
 * loading ("—" values, pulsing chart) and error states.
 */
import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { Banner, HolderScreen, LinkButton, Skeleton, type IconName } from '@/components/dashboard/ui'
import { SummaryTile, TileGrid, type TileTone } from '@/components/issuer/ui'
import { DonutChart, type DonutSegment } from '@/components/issuer/DonutChart'
import { getIssuerCertificateStats, type IssuerCertificateStats } from '@/lib/api/dashboard'
import { useApiQuery } from '@/lib/api/useApiQuery'

const EMPTY_STATS: IssuerCertificateStats = { total: 0, issued: 0, pendingRegistration: 0, failedRegistration: 0, revoked: 0, issuedThisMonth: 0 }

const STAT_CARDS: { key: keyof IssuerCertificateStats; label: string; icon: IconName; tone: TileTone }[] = [
  { key: 'total', label: 'Total certificates', icon: 'document-text-outline', tone: 'blue' },
  { key: 'issued', label: 'Issued', icon: 'shield-checkmark-outline', tone: 'green' },
  { key: 'pendingRegistration', label: 'Pending registration', icon: 'hourglass-outline', tone: 'amber' },
  { key: 'failedRegistration', label: 'Registration failed', icon: 'warning-outline', tone: 'rose' },
  { key: 'revoked', label: 'Revoked', icon: 'ban-outline', tone: 'slate' },
  { key: 'issuedThisMonth', label: 'Issued this month', icon: 'document-text-outline', tone: 'blue' },
]

export default function IssuerOverview() {
  const router = useRouter()
  const [selected, setSelected] = useState<string | null>(null)
  const { data, loading, error, reload } = useApiQuery(getIssuerCertificateStats, 'Unable to load issuer dashboard data.')
  const stats = data ?? EMPTY_STATS
  const ready = !!data
  const initialLoading = loading && !data

  const breakdown = useMemo<DonutSegment[]>(() => [
    { name: 'Issued', value: stats.issued, color: '#10B981' },
    { name: 'Pending registration', value: stats.pendingRegistration, color: '#F59E0B' },
    { name: 'Registration failed', value: stats.failedRegistration, color: '#F43F5E' },
    { name: 'Revoked', value: stats.revoked, color: '#64748B' },
    {
      name: 'Other statuses',
      value: Math.max(0, stats.total - stats.issued - stats.pendingRegistration - stats.failedRegistration - stats.revoked),
      color: '#CBD5E1',
    },
  ].filter(seg => seg.value > 0), [stats])

  const issuedShare = stats.total > 0 ? Math.round((stats.issued / stats.total) * 100) : 0
  const toCertificates = () => router.navigate('/(issuer)/certificates')

  return (
    <HolderScreen>
      {/* Hero */}
      <LinearGradient colors={['#000F3E', '#002A7A', '#0050F5']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <View pointerEvents="none" style={s.heroRing} />
        <View pointerEvents="none" style={s.heroGlow} />
        <View style={s.heroPill}>
          <Ionicons name="shield-checkmark-outline" size={14} color="#DBEAFE" />
          <Text style={s.heroPillText}>ISSUER WORKSPACE</Text>
        </View>
        <Text style={s.heroTitle}>Your credentials, at a glance</Text>
        <Text style={s.heroText}>Track certificate progress and keep your institution’s credentials moving.</Text>
        <View style={s.heroActions}>
          <HeroButton label="Issue a certificate" icon="add" solid onPress={() => router.navigate('/(issuer)/issue')} />
          <HeroButton label="View certificates" trailingIcon="arrow-forward" onPress={toCertificates} />
        </View>
      </LinearGradient>

      {error ? (
        <Banner tone="error" action={<LinkButton label="Try again" color="#BE123C" onPress={reload} />}>{error}</Banner>
      ) : null}

      {/* Certificate performance */}
      <View style={{ gap: 14 }}>
        <View style={s.sectionHead}>
          <View style={{ flex: 1 }}>
            <Text style={s.sectionTitle}>Certificate performance</Text>
            <Text style={s.sectionSub}>A snapshot of your institution’s certificate portfolio</Text>
          </View>
          <Text style={s.sectionMeta}>Account totals</Text>
        </View>
        <TileGrid>
          {STAT_CARDS.map(card => (
            <SummaryTile key={card.key} label={card.label} value={ready ? stats[card.key].toLocaleString() : '—'} icon={card.icon} tone={card.tone} />
          ))}
        </TileGrid>
      </View>

      {/* Portfolio status */}
      <View style={s.card}>
        <Text style={s.cardTitle}>Portfolio status</Text>
        <Text style={s.cardSub}>Current distribution of your certificates</Text>
        {initialLoading ? (
          <View style={s.chartPlaceholder}><Skeleton style={{ width: 160, height: 160, borderRadius: 80 }} /></View>
        ) : !ready ? (
          <Text style={s.empty}>Portfolio statistics are unavailable.</Text>
        ) : stats.total === 0 ? (
          <Text style={s.empty}>Issue certificates to see your portfolio breakdown.</Text>
        ) : (
          <View style={{ gap: 18, marginTop: 16 }}>
            <DonutChart
              segments={breakdown}
              size={200}
              thickness={26}
              centerValue={stats.total.toLocaleString()}
              centerLabel="certificates"
              selected={selected}
              onSelect={setSelected}
            />
            <View style={{ gap: 4 }}>
              {breakdown.map(seg => {
                const active = selected === seg.name
                return (
                  <Pressable
                    key={seg.name}
                    onPress={() => setSelected(active ? null : seg.name)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${seg.name}: ${seg.value}`}
                    style={[s.legendRow, active && { backgroundColor: H.softBlue }]}
                  >
                    <View style={[s.legendDot, { backgroundColor: seg.color }]} />
                    <Text style={s.legendLabel} numberOfLines={1}>{seg.name}</Text>
                    <Text style={s.legendValue}>{seg.value.toLocaleString()}</Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        )}
      </View>

      {/* Issued share */}
      <View style={s.shareCard}>
        <Text style={s.shareLabel}>Issued share</Text>
        <Text style={s.shareValue}>{ready ? `${issuedShare}%` : '—'}</Text>
        <Text style={s.shareText}>
          {initialLoading
            ? 'Loading portfolio statistics.'
            : !ready
              ? 'Portfolio statistics are unavailable.'
              : `${stats.issued.toLocaleString()} of ${stats.total.toLocaleString()} certificates are currently issued.`}
        </Text>
        <View
          style={s.track}
          accessibilityRole="progressbar"
          accessibilityLabel={ready ? `${issuedShare}% of certificates are currently issued` : 'Portfolio status unavailable'}
          accessibilityValue={{ min: 0, max: 100, now: ready ? issuedShare : 0 }}
        >
          <LinearGradient colors={[H.brand, '#10B981']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.fill, { width: `${ready ? issuedShare : 0}%` }]} />
        </View>
        <View style={s.trackLabels}>
          <Text style={s.trackLabel}>Issued</Text>
          <Text style={s.trackLabel}>Portfolio total</Text>
        </View>
      </View>

      {/* Call to action */}
      <View style={s.cta}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
          <View style={s.ctaIcon}><Ionicons name="documents-outline" size={21} color={H.brand} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>Ready to manage your portfolio?</Text>
            <Text style={s.ctaText}>Review issued credentials, check registration status, or prepare your next batch.</Text>
          </View>
        </View>
        <Pressable onPress={toCertificates} accessibilityRole="link" hitSlop={8} style={({ pressed }) => [s.ctaLink, pressed && { opacity: 0.7 }]}>
          <Text style={s.ctaLinkText}>Go to certificates</Text>
          <Ionicons name="arrow-forward" size={16} color={H.brand} />
        </Pressable>
      </View>
    </HolderScreen>
  )
}

function HeroButton({ label, icon, trailingIcon, solid, onPress }: { label: string; icon?: IconName; trailingIcon?: IconName; solid?: boolean; onPress: () => void }) {
  const color = solid ? '#0048D9' : '#FFFFFF'
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.heroBtn, solid ? s.heroPrimary : s.heroSecondary, pressed && { opacity: 0.85 }]}>
      {icon ? <Ionicons name={icon} size={17} color={color} /> : null}
      <Text style={[s.heroBtnText, { color, fontWeight: solid ? '700' : '600' }]}>{label}</Text>
      {trailingIcon ? <Ionicons name={trailingIcon} size={16} color={color} /> : null}
    </Pressable>
  )
}

const s = StyleSheet.create({
  // Website: gradient #000F3E → #002A7A → #0050F5 with two decorative circles.
  hero: { borderRadius: 24, paddingHorizontal: 22, paddingVertical: 26, gap: 8, overflow: 'hidden', elevation: 6, shadowColor: '#002777', shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 12 } },
  heroGlow: { position: 'absolute', width: 280, height: 280, borderRadius: 140, backgroundColor: 'rgba(255,255,255,0.05)', right: 40, bottom: -200 },
  heroRing: { position: 'absolute', width: 230, height: 230, borderRadius: 115, borderWidth: 28, borderColor: 'rgba(255,255,255,0.06)', right: -70, top: -110 },
  heroPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, paddingVertical: 5, marginBottom: 6 },
  heroPillText: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.6, color: '#DBEAFE' },
  heroTitle: { fontSize: 24, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.4 },
  heroText: { fontSize: 14, lineHeight: 21, color: 'rgba(219,234,254,0.85)' },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  heroBtn: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, flexGrow: 1 },
  heroBtnText: { fontSize: 14 },
  heroPrimary: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  heroSecondary: { backgroundColor: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.25)' },

  sectionHead: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: H.navy },
  sectionSub: { marginTop: 3, fontSize: 13.5, color: '#64748B', lineHeight: 19 },
  sectionMeta: { fontSize: 12, fontWeight: '500', color: '#94A3B8' },

  card: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#F1F5F9', padding: 20, ...cardShadow },
  cardTitle: { fontSize: 16, fontWeight: '700', color: H.navy },
  cardSub: { marginTop: 3, fontSize: 13.5, color: '#64748B' },
  empty: { paddingVertical: 56, textAlign: 'center', fontSize: 13.5, color: '#94A3B8' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingHorizontal: 10, borderRadius: 10 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { flex: 1, fontSize: 14, color: '#475569' },
  legendValue: { fontSize: 14, fontWeight: '700', color: H.navy, fontVariant: ['tabular-nums'] },

  shareCard: { borderRadius: 18, borderWidth: 1, borderColor: '#DCE7FF', backgroundColor: '#F0F5FF', padding: 20 },
  shareLabel: { fontSize: 14, fontWeight: '600', color: '#64748B' },
  shareValue: { marginTop: 6, fontSize: 36, fontWeight: '800', color: H.navy, letterSpacing: -0.8 },
  shareText: { marginTop: 6, fontSize: 13.5, lineHeight: 20, color: '#64748B' },
  track: { marginTop: 22, height: 10, borderRadius: 5, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
  chartPlaceholder: { minHeight: 220, alignItems: 'center', justifyContent: 'center' },
  trackLabels: { marginTop: 8, flexDirection: 'row', justifyContent: 'space-between' },
  trackLabel: { fontSize: 12, fontWeight: '500', color: '#94A3B8' },

  cta: { borderRadius: 18, borderWidth: 1, borderColor: '#DCE7FF', backgroundColor: '#F0F5FF', padding: 20, gap: 16 },
  ctaIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...cardShadow },
  ctaText: { marginTop: 4, fontSize: 13.5, lineHeight: 20, color: '#64748B' },
  ctaLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32 },
  ctaLinkText: { fontSize: 14, fontWeight: '700', color: H.brand },
})

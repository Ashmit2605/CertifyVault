import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { useCurrentProfile } from '@/components/auth/RequireAuth'
import { useHolderStore } from '@/components/holder/HolderStore'
import { Button, Card, HolderScreen, SectionLabel, StatCard, StatusPill } from '@/components/dashboard/ui'
import { HOME_RECENT_ACTIVITY, formatDate } from '@/data/holderMockData'

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export default function HolderHome() {
  const router = useRouter()
  const profile = useCurrentProfile()
  const { credentials } = useHolderStore()
  const revoked = credentials.filter(item => item.status.toLowerCase().includes('revok')).length
  const recent = credentials[0]

  return (
    <HolderScreen>
      <View>
        <Text style={s.greeting}>{greeting()}, {profile.firstName || 'there'} 👋</Text>
        <Text style={s.subtitle}>Your credentials are safe and verified.</Text>
      </View>

      <View style={{ gap: 14 }}>
        <StatCard label="Total Certificates" value={String(credentials.length)} icon="document-text-outline" color={H.brand} bg={H.blueBg} />
        <StatCard label="Verified" value={String(credentials.length - revoked)} icon="shield-checkmark-outline" color={H.green} bg={H.greenBg} />
        <StatCard label="Revoked" value={String(revoked)} icon="shield-outline" color={H.red} bg={H.redBg} />
      </View>

      {recent ? (
        <Card style={{ padding: 22 }}>
          <SectionLabel style={{ marginBottom: 16 }}>Recent Certificate</SectionLabel>
          <View style={s.certRow}>
            <View style={s.certIcon}><Text style={{ fontSize: 26 }}>{recent.icon}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={s.certTitle}>{recent.title}</Text>
              <Text style={s.certIssuer}>{recent.institutionName}</Text>
              <Text style={s.certDate}>Issued: {formatDate(recent.issueDate)}</Text>
              <View style={{ marginTop: 8 }}>
                <StatusPill label="Verified" tone="green" icon="shield-checkmark-outline" />
              </View>
            </View>
          </View>
          <View style={s.actions}>
            <Button label="View" icon="eye-outline" variant="outline" style={{ flex: 1 }} onPress={() => router.navigate('/(holder)/certificates')} />
            <Button label="Share" icon="share-social-outline" style={{ flex: 1 }} onPress={() => router.navigate({ pathname: '/(holder)/share', params: { certificate: recent.certificateId } })} />
          </View>
        </Card>
      ) : null}

      <Card style={{ padding: 22 }}>
        <SectionLabel style={{ marginBottom: 16 }}>Recent Activity</SectionLabel>
        <View style={{ gap: 16 }}>
          {HOME_RECENT_ACTIVITY.map(item => (
            <View key={item.text} style={s.activityRow}>
              <View style={[s.activityIcon, { backgroundColor: item.bg }]}>
                <Ionicons name={item.icon} size={16} color={item.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.activityText}>{item.text}</Text>
                <Text style={s.activityTime}>{item.time}</Text>
              </View>
            </View>
          ))}
        </View>
      </Card>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  greeting: { fontSize: 25, fontWeight: '600', color: H.navy, letterSpacing: -0.3 },
  subtitle: { marginTop: 4, fontSize: 14.5, color: H.muted },
  certRow: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  certIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: H.blueBg, alignItems: 'center', justifyContent: 'center' },
  certTitle: { fontSize: 17, fontWeight: '600', color: H.navy },
  certIssuer: { fontSize: 14, color: H.muted, marginTop: 2 },
  certDate: { fontSize: 13, color: H.muted3, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 20 },
  activityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  activityIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  activityText: { fontSize: 13.5, color: H.navy, lineHeight: 19 },
  activityTime: { fontSize: 12, color: H.muted3, marginTop: 2 },
})

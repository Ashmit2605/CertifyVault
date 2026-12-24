/**
 * Holder Overview (website: Components/HolderDashComponents/home.tsx).
 * Sections, in website order: greeting, three stat cards (Total / Issued /
 * Revoked), the featured Recent Certificate with View and Share, and Recent
 * Activity.
 *
 * Wallet data comes from GET /holder/credentials, the endpoint the website's
 * My Certificates page uses (newest claim first). The endpoint provides
 * certificate lifecycle status, not an independent blockchain verdict.
 * The backend has no holder activity feed yet, so Recent Activity says so
 * instead of showing sample entries.
 */
import { StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { useCurrentProfile } from '@/components/auth/RequireAuth'
import { Banner, Button, Card, HolderScreen, LinkButton, SectionLabel, Skeleton, StatCard, StatusPill } from '@/components/dashboard/ui'
import { getHolderCredentials } from '@/lib/api/dashboard'
import { useApiQuery } from '@/lib/api/useApiQuery'

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

type CertificateStatusView = {
  label: string
  tone: 'green' | 'amber' | 'red' | 'gray'
  icon: 'checkmark-circle-outline' | 'time-outline' | 'shield-half-outline' | 'alert-circle-outline'
}

function certificateStatusView(status: string): CertificateStatusView {
  switch (status.trim().toLowerCase()) {
    case 'issued':
      return { label: 'Issued', tone: 'green', icon: 'checkmark-circle-outline' }
    case 'pending_registration':
      return { label: 'Pending registration', tone: 'amber', icon: 'time-outline' }
    case 'registration_failed':
      return { label: 'Registration failed', tone: 'red', icon: 'alert-circle-outline' }
    case 'revocation_pending':
      return { label: 'Revocation pending', tone: 'amber', icon: 'time-outline' }
    case 'revoked':
      return { label: 'Revoked', tone: 'red', icon: 'shield-half-outline' }
    case 'rejected':
      return { label: 'Rejected', tone: 'red', icon: 'alert-circle-outline' }
    case 'expired':
      return { label: 'Expired', tone: 'gray', icon: 'time-outline' }
    default: {
      const label = status.trim()
        ? status.trim().replace(/[_-]+/g, ' ').replace(/\b\w/g, value => value.toUpperCase())
        : 'Status unavailable'
      return { label, tone: 'gray', icon: 'alert-circle-outline' }
    }
  }
}

/** "15 June 2026", as on the website. */
function formatIssueDate(value: string | null) {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function HolderHome() {
  const router = useRouter()
  const profile = useCurrentProfile()
  const { data: credentials, loading, error, reload } = useApiQuery(getHolderCredentials, 'Unable to load your certificates.')

  const list = credentials ?? []
  const ready = !!credentials
  const count = (value: number) => (ready ? String(value) : '—')
  const revoked = list.filter(item => item.status.toLowerCase() === 'revoked').length
  const issued = list.filter(item => item.status.toLowerCase() === 'issued').length
  const recent = list[0]
  const recentStatus = recent ? certificateStatusView(recent.status) : null

  return (
    <HolderScreen>
      <View>
        <Text style={s.greeting}>{greeting()}, {profile.firstName || 'there'} 👋</Text>
        <Text style={s.subtitle}>Your credentials and their latest issuer-reported status.</Text>
      </View>

      {error ? (
        <Banner tone="error" action={<LinkButton label="Try again" color="#BE123C" onPress={() => void reload()} />}>{error}</Banner>
      ) : null}

      <View style={{ gap: 14 }}>
        <StatCard label="Total Certificates" value={count(list.length)} icon="document-text-outline" color={H.brand} bg={H.blueBg} />
        <StatCard label="Issued" value={count(issued)} icon="shield-checkmark-outline" color={H.green} bg={H.greenBg} />
        <StatCard label="Revoked" value={count(revoked)} icon="shield-half-outline" color={H.red} bg={H.redBg} />
      </View>

      <Card style={{ padding: 22 }}>
        <SectionLabel style={{ marginBottom: 16 }}>Recent Certificate</SectionLabel>
        {!ready && loading ? (
          <View style={s.certRow}>
            <Skeleton style={{ width: 56, height: 56, borderRadius: 16 }} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton style={{ height: 18, width: '75%' }} />
              <Skeleton style={{ height: 14, width: '50%' }} />
            </View>
          </View>
        ) : recent ? (
          <>
            <View style={s.certRow}>
              <View style={s.certIcon}><Text style={{ fontSize: 26 }}>🎓</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.certTitle}>{recent.title}</Text>
                <Text style={s.certIssuer}>{recent.institutionName ?? 'Issuing institution'}</Text>
                <Text style={s.certDate}>Issued: {formatIssueDate(recent.issueDate)}</Text>
                <View style={{ marginTop: 8 }}>
                  {recentStatus ? (
                    <StatusPill label={recentStatus.label} tone={recentStatus.tone} icon={recentStatus.icon} />
                  ) : null}
                </View>
              </View>
            </View>
            <View style={s.actions}>
              <Button label="View" icon="eye-outline" variant="outline" style={{ flex: 1 }} onPress={() => router.navigate('/(holder)/certificates')} />
              <Button label="Share" icon="share-social-outline" style={{ flex: 1 }} onPress={() => router.navigate({ pathname: '/(holder)/share', params: { certificate: recent.certificateId } })} />
            </View>
          </>
        ) : (
          <Text style={s.empty}>{ready ? 'No certificates in your wallet yet.' : 'Your certificates could not be loaded.'}</Text>
        )}
      </Card>

      <Card style={{ padding: 22 }}>
        <SectionLabel style={{ marginBottom: 12 }}>Recent Activity</SectionLabel>
        <Text style={s.empty}>Activity history isn’t available yet.</Text>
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
  empty: { fontSize: 13.5, color: H.muted3, lineHeight: 19 },
})

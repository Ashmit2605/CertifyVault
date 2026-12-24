import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Banner, Button, Card, EmptyState, HolderScreen, PageTitle, StatusPill, type IconName, type Tone } from '@/components/dashboard/ui'
import { H } from '@/constants/dashboardTheme'
import { getHolderActivity, type HolderActivityEvent } from '@/lib/api/activity'
import { useApiQuery } from '@/lib/api/useApiQuery'

const categoryMeta: Record<HolderActivityEvent['category'], { label: string; icon: IconName; color: string; background: string }> = {
  credential: { label: 'Credential', icon: 'document-text-outline', color: H.green, background: H.greenBg },
  verification: { label: 'Verification', icon: 'shield-checkmark-outline', color: H.brand, background: H.blueBg },
  issue: { label: 'Issue', icon: 'chatbox-ellipses-outline', color: H.amber, background: H.amberBg },
  claim: { label: 'Claim', icon: 'document-attach-outline', color: H.brand, background: H.blueBg },
}

function formatDateTime(value: string) {
  const date = new Date(value)
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function statusTone(event: HolderActivityEvent): Tone {
  const status = (event.statusLabel ?? '').toUpperCase()
  if (event.category === 'verification') {
    if (status === 'VERIFIED AUTHENTIC') return 'green'
    if (status === 'VERIFIED TAMPERED') return 'red'
    return 'amber'
  }
  if (event.category === 'issue') {
    if (status.endsWith('RESOLVED')) return 'green'
    if (status.endsWith('DECLINED')) return 'red'
    if (status.endsWith('UNDER REVIEW')) return 'amber'
  }
  if (event.category === 'claim') {
    if (status.endsWith('CLAIMED')) return 'green'
    if (status.endsWith('REJECTED') || status.endsWith('DECLINED')) return 'red'
    if (status.endsWith('PENDING') || status.endsWith('REQUESTED')) return 'amber'
  }
  return 'blue'
}

export default function ActivityScreen() {
  const { data, loading, error, reload } = useApiQuery(
    getHolderActivity,
    'Unable to load activity history.',
  )
  const events = data?.events ?? []
  const sourceErrors = data?.sourceErrors ?? []

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen
        refreshControl={
          <RefreshControl
            refreshing={loading && data !== null}
            onRefresh={() => void reload()}
            tintColor={H.brand}
            colors={[H.brand]}
          />
        }
      >
        <PageTitle title="Activity" subtitle="Dated events available from your wallet and holder services" />

        {error ? (
          <Banner tone="error" action={<Button label="Retry" small variant="ghost" onPress={() => void reload()} />}>
            {error}
          </Banner>
        ) : null}

        {sourceErrors.length > 0 ? (
          <Banner tone="warning" action={<Button label="Retry" small variant="ghost" onPress={() => void reload()} />}>
            Some activity sources could not be loaded: {sourceErrors.map(item => `${item.source}: ${item.message}`).join(' ')}
          </Banner>
        ) : null}

        {loading && data === null ? (
          <View style={s.loading}>
            <ActivityIndicator color={H.brand} />
            <Text style={s.muted}>Loading activity…</Text>
          </View>
        ) : events.length === 0 ? (
          !error ? (
            <EmptyState>
              {sourceErrors.length
                ? 'No dated events were returned by the activity sources that loaded.'
                : 'No dated credential claims, claim requests, verification reports, or issue submissions are available yet.'}
            </EmptyState>
          ) : null
        ) : (
          <View style={s.list}>
            {events.map(event => {
              const meta = categoryMeta[event.category]
              return (
                <Card key={event.id} style={s.eventCard}>
                  <View style={s.eventRow}>
                    <View style={[s.icon, { backgroundColor: meta.background }]}>
                      <Ionicons name={meta.icon} size={18} color={meta.color} />
                    </View>
                    <View style={s.eventContent}>
                      <View style={s.eventHeading}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={s.category}>{meta.label}</Text>
                        <Text style={s.eventTitle}>{event.title}</Text>
                      </View>
                      {event.statusLabel ? <StatusPill label={event.statusLabel} tone={statusTone(event)} bordered /> : null}
                      </View>
                      <Text style={s.detail}>{event.detail}</Text>
                      {event.certificateId ? <Text selectable style={s.certificateId}>{event.certificateId}</Text> : null}
                      <Text style={s.date}>{formatDateTime(event.occurredAt)}</Text>
                    </View>
                  </View>
                </Card>
              )
            })}
          </View>
        )}

        <Text style={s.note}>
          Claim and issue statuses are current states, not dated status-change events. Share-link history and certificate status changes are not included because no holder-wide history endpoint exposes them.
        </Text>
      </HolderScreen>
    </View>
  )
}

const s = StyleSheet.create({
  loading: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 12 },
  muted: { color: H.muted, fontSize: 13 },
  list: { gap: 12 },
  eventCard: { padding: 16 },
  eventRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  eventContent: { flex: 1, gap: 5 },
  eventHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  category: { color: H.muted2, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  eventTitle: { flex: 1, color: H.navy, fontSize: 14, fontWeight: '700' },
  detail: { color: H.text2, fontSize: 13, lineHeight: 18 },
  certificateId: { color: H.muted2, fontSize: 11, lineHeight: 16 },
  date: { color: H.muted, fontSize: 12, marginTop: 2 },
  note: { color: H.muted2, fontSize: 11.5, lineHeight: 17 },
})

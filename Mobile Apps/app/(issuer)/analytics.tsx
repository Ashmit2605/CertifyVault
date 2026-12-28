import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, HolderScreen, PageTitle } from '@/components/dashboard/ui'
import { IconButton, issuerStyles as is } from '@/components/issuer/ui'
import { useApiQuery } from '@/lib/api/useApiQuery'
import { getIssuerAnalytics, type AnalyticsDays } from '@/lib/api/certificates'

const C = { brand: '#0050F5', emerald: '#10B981', amber: '#F59E0B', rose: '#F43F5E', violet: '#8B5CF6', cyan: '#06B6D4', slate: '#64748B' }
const PIE_PALETTE = [C.brand, C.emerald, C.amber, C.rose, C.violet, C.cyan, C.slate]
const TYPE_LABELS: Record<string, string> = { degree: 'Degree', diploma: 'Diploma', bonafide: 'Bonafide', course: 'Course', internship: 'Internship', training: 'Training', achievement: 'Achievement', custom: 'Custom' }
const STATUS_LABELS: Record<string, string> = { issued: 'Issued', pending_registration: 'Pending reg.', registration_failed: 'Reg. failed', revocation_pending: 'Revocation pending', revoked: 'Revoked', expired: 'Expired' }
const STATUS_COLORS: Record<string, string> = { issued: C.emerald, pending_registration: C.amber, registration_failed: C.rose, revocation_pending: C.amber, revoked: C.slate, expired: C.slate }
const RANGE_OPTIONS: { label: string; value: AnalyticsDays }[] = [
  { label: 'Last 7 days', value: 7 },
  { label: 'Last 30 days', value: 30 },
  { label: 'Last 90 days', value: 90 },
  { label: 'Last year', value: 365 },
]

function fmtBucket(bucket: string, unit: string) {
  if (unit === 'month') {
    const [y, m] = bucket.split('-')
    return new Date(Number(y), Number(m) - 1).toLocaleString('en', { month: 'short' })
  }
  return new Date(bucket).toLocaleString('en', { month: 'short', day: 'numeric' })
}

/** Website Analytics: range selector and six chart cards (charts drawn with Views on mobile). */
export default function Analytics() {
  const [days, setDays] = useState<AnalyticsDays>(30)
  const [committedDays, setCommittedDays] = useState<AnalyticsDays>(30)
  const [refreshing, setRefreshing] = useState(false)
  const fetchAnalytics = useCallback((token: string) => getIssuerAnalytics(token, committedDays), [committedDays])
  const { data, loading, error, reload } = useApiQuery(fetchAnalytics, 'Analytics could not be loaded.')
  const skipFirstRangeReload = useRef(true)
  const unit = data?.window.unit ?? 'day'
  const bc = data?.blockchain ?? { confirmed: 0, submitted: 0, failed: 0, notSubmitted: 0 }
  const bcTotal = bc.confirmed + bc.submitted + bc.failed + bc.notSubmitted
  const issuanceTrend = data?.issuanceTrend ?? []
  const revocationTrend = data?.revocationTrend ?? []
  const claimTrend = data?.claimTrend ?? []
  const typeBreakdown = data?.typeBreakdown ?? []
  const statusBreakdown = data?.statusBreakdown ?? []
  const typesTotal = typeBreakdown.reduce((sum, row) => sum + row.count, 0)

  useEffect(() => {
    setCommittedDays(days)
  }, [days])

  useEffect(() => {
    if (skipFirstRangeReload.current) {
      skipFirstRangeReload.current = false
      return
    }
    void reload()
  }, [committedDays, reload])

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <PageTitle title="Analytics" subtitle="Trends across issuance, claims, and on-chain activity." />
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <SelectField<AnalyticsDays> value={days} options={RANGE_OPTIONS} onChange={setDays} />
        </View>
        <IconButton icon="refresh" label="Refresh" disabled={loading} onPress={() => void reload()} />
      </View>
      {error ? (
        <View style={{ gap: 8 }}>
          <Banner tone="error">{error}</Banner>
          <Button small variant="outline" label="Retry analytics" onPress={() => void reload()} />
        </View>
      ) : null}
      {loading && !data ? <ActivityIndicator color={H.brand} /> : null}

      <ChartCard title="Certificates Issued" description="Volume of certificates issued in the selected window" loading={loading && !data}>
        <Columns data={issuanceTrend.map(row => ({ label: fmtBucket(row.bucket, unit), parts: [{ value: row.value, color: C.brand }] }))} />
      </ChartCard>

      <ChartCard title="Claim Activity" description="Credential claims by outcome over time" loading={loading && !data}>
        <Columns data={claimTrend.map(row => ({ label: fmtBucket(row.bucket, unit), parts: [{ value: row.claimed, color: C.emerald }, { value: row.requested, color: C.amber }, { value: row.rejected, color: C.rose }] }))} />
        <Legend items={[{ label: 'Claimed', color: C.emerald }, { label: 'Pending', color: C.amber }, { label: 'Rejected', color: C.rose }]} />
      </ChartCard>

      <ChartCard title="Certificate Types" description={`${typesTotal.toLocaleString()} certificates total`} loading={loading && !data}>
        {typeBreakdown.length === 0 ? <Text style={is.rowSub}>No certificates issued yet.</Text> : (
          <>
            <View style={s.stack}>
              {typeBreakdown.map((t, i) => <View key={t.type} style={{ flex: t.count, backgroundColor: PIE_PALETTE[i % PIE_PALETTE.length] }} />)}
            </View>
            {typeBreakdown.map((t, i) => (
              <View key={t.type} style={s.legendRow}>
                <View style={[s.dot, { backgroundColor: PIE_PALETTE[i % PIE_PALETTE.length] }]} />
                <Text style={s.legendLabel}>{TYPE_LABELS[t.type] ?? t.type}</Text>
                <Text style={s.legendValue}>{t.count}</Text>
              </View>
            ))}
          </>
        )}
      </ChartCard>

      <ChartCard title="Certificate Status Snapshot" description="Current distribution across all certificates" loading={loading && !data}>
        {statusBreakdown.length === 0 ? <Text style={is.rowSub}>No certificates issued yet.</Text>
          : <HBars data={statusBreakdown.map(row => ({ label: STATUS_LABELS[row.status] ?? row.status, value: row.count, color: STATUS_COLORS[row.status] ?? C.slate }))} />}
      </ChartCard>

      <ChartCard title="Revocations" description="Certificates revoked in the selected window" loading={loading && !data}>
        <Columns data={revocationTrend.map(row => ({ label: fmtBucket(row.bucket, unit), parts: [{ value: row.value, color: C.rose }] }))} />
      </ChartCard>

      <ChartCard title="Blockchain Registration Health" description="All-time on-chain registration outcomes" loading={loading && !data}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Metric icon="link-outline" label="Total" value={bcTotal.toLocaleString()} />
          <Metric icon="checkmark-circle-outline" label="Confirmed" value={bcTotal > 0 ? `${((bc.confirmed / bcTotal) * 100).toFixed(1)}%` : '—'} color={C.emerald} />
          <Metric icon="close-circle-outline" label="Failed" value={bc.failed.toLocaleString()} color={C.rose} />
        </View>
        {bcTotal === 0 ? <Text style={is.rowSub}>No blockchain registrations yet.</Text> : (
          <HBars data={[
            { label: 'Confirmed', value: bc.confirmed, color: C.emerald },
            { label: 'Submitted', value: bc.submitted, color: C.amber },
            { label: 'Failed', value: bc.failed, color: C.rose },
            { label: 'Not submitted', value: bc.notSubmitted, color: C.slate },
          ]} />
        )}
      </ChartCard>
      <Text style={[is.rowMeta, { textAlign: 'center' }]}>Analytics use the selected reporting window and current all-time certificate totals.</Text>
    </HolderScreen>
  )
}

function ChartCard({ title, description, loading, children }: { title: string; description?: string; loading: boolean; children: React.ReactNode }) {
  return (
    <Card style={{ gap: 14 }}>
      <View>
        <Text style={is.cardTitle}>{title}</Text>
        {description ? <Text style={is.cardDesc}>{description}</Text> : null}
      </View>
      {loading ? <View style={s.skeleton} /> : children}
    </Card>
  )
}

/** Column chart; several parts per column render as a stack. */
function Columns({ data }: { data: { label: string; parts: { value: number; color: string }[] }[] }) {
  const max = Math.max(1, ...data.map(d => d.parts.reduce((sum, p) => sum + p.value, 0)))
  const every = Math.ceil(data.length / 6)
  return (
    <View>
      <View style={s.columns}>
        {data.map(d => {
          const total = d.parts.reduce((sum, p) => sum + p.value, 0)
          return (
            <View key={d.label} style={s.column} accessibilityLabel={`${d.label}: ${total}`}>
              <Text style={s.columnValue}>{total || ''}</Text>
              <View style={[s.columnBar, { height: `${(total / max) * 82}%` }]}>
                {[...d.parts].reverse().filter(p => p.value > 0).map((p, i) => <View key={i} style={{ flex: p.value, backgroundColor: p.color }} />)}
              </View>
            </View>
          )
        })}
      </View>
      <View style={s.axis}>
        {data.map((d, i) => <Text key={d.label} style={s.axisLabel} numberOfLines={1}>{i % every === 0 ? d.label : ''}</Text>)}
      </View>
    </View>
  )
}

function HBars({ data }: { data: { label: string; value: number; color: string }[] }) {
  const max = Math.max(1, ...data.map(d => d.value))
  return (
    <View style={{ gap: 10 }}>
      {data.map(d => (
        <View key={d.label} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.legendLabel}>{d.label}</Text>
            <Text style={s.legendValue}>{d.value}</Text>
          </View>
          <View style={s.track}><View style={[s.fill, { width: `${(d.value / max) * 100}%`, backgroundColor: d.color }]} /></View>
        </View>
      ))}
    </View>
  )
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, justifyContent: 'center' }}>
      {items.map(i => (
        <View key={i.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={[s.dot, { backgroundColor: i.color }]} />
          <Text style={is.rowMeta}>{i.label}</Text>
        </View>
      ))}
    </View>
  )
}

function Metric({ icon, label, value, color = H.navy }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string; color?: string }) {
  return (
    <View style={s.metric}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Ionicons name={icon} size={12} color={H.muted2} />
        <Text style={is.rowMeta}>{label}</Text>
      </View>
      <Text style={[s.metricValue, { color }]}>{value}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  skeleton: { height: 160, borderRadius: 12, backgroundColor: H.soft },
  columns: { height: 170, flexDirection: 'row', alignItems: 'flex-end', gap: 4, borderBottomWidth: 1, borderBottomColor: '#EEF2F9' },
  column: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  columnBar: { width: '72%', minHeight: 2, borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden', backgroundColor: '#EEF2F9' },
  columnValue: { fontSize: 9.5, color: H.muted2, marginBottom: 2 },
  axis: { flexDirection: 'row', gap: 4, marginTop: 4 },
  axisLabel: { flex: 1, fontSize: 9.5, color: '#94A3B8', textAlign: 'center' },
  stack: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { flex: 1, fontSize: 13, color: H.text2 },
  legendValue: { fontSize: 13, fontWeight: '700', color: H.navy },
  track: { height: 10, borderRadius: 5, backgroundColor: '#EEF2F9', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
  metric: { flexGrow: 1, flexBasis: 88, backgroundColor: H.softBlue, borderRadius: 12, padding: 10, gap: 4 },
  metricValue: { fontSize: 18, fontWeight: '800' },
})

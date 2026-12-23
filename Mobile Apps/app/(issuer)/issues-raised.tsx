import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, Card, Chip, EmptyState, HolderScreen, LinkButton, PageTitle, StatusPill, type Tone } from '@/components/dashboard/ui'
import { Eyebrow, SearchBar, SummaryTile, TileGrid, issuerStyles as is } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import type { CertificateIssue, IssueStatus } from '@/data/issuerMockData'

const STATUS_FILTERS = ['All issues', 'New', 'Under review', 'Resolved', 'Declined'] as const
type StatusFilter = (typeof STATUS_FILTERS)[number]
const statusTone: Record<IssueStatus, Tone> = { New: 'blue', 'Under review': 'amber', Resolved: 'green', Declined: 'gray' }

/** Website IssuerIssues: holder-raised certificate issues with summary, filters and a review panel. */
export default function IssuesRaised() {
  const { issues, setIssueStatus } = useIssuerStore()
  const [filter, setFilter] = useState<StatusFilter>('All issues')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const count = (status: IssueStatus) => issues.filter(i => i.status === status).length
  const selected = issues.find(i => i.id === selectedId)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return issues.filter(i =>
      (filter === 'All issues' || i.status === filter) &&
      (!q || [i.id, i.holder, i.email, i.certificateId, i.credential, i.category].some(v => v.toLowerCase().includes(q))))
  }, [filter, issues, search])

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <View>
          <Eyebrow icon="chatbox-ellipses-outline">Holder support</Eyebrow>
          <PageTitle title="Issues raised" subtitle="Review certificate corrections and requests submitted by your credential holders." />
          <View style={s.queue}><Ionicons name="shield-checkmark-outline" size={16} color="#059669" /><Text style={s.queueText}>Issuer review queue</Text></View>
        </View>

        <TileGrid>
          <SummaryTile label="Total issues" value={issues.length} icon="chatbox-ellipses-outline" tone="blue" />
          <SummaryTile label="New requests" value={count('New')} icon="alert-circle-outline" tone="amber" />
          <SummaryTile label="Under review" value={count('Under review')} icon="time-outline" tone="violet" />
          <SummaryTile label="Resolved" value={count('Resolved')} icon="checkmark-done-outline" tone="green" />
        </TileGrid>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {STATUS_FILTERS.map(f => (
            <Chip key={f} rounded="md" active={filter === f} onPress={() => setFilter(f)}
              label={`${f} (${f === 'All issues' ? issues.length : count(f)})`} />
          ))}
        </View>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Search holder or certificate" />

        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={is.rowTitle}>Requests</Text>
          <Text style={is.rowMeta}>{filtered.length} shown</Text>
        </View>
        {filtered.length === 0 ? <EmptyState>No matching issues. Try another search or status filter.</EmptyState> : (
          <View style={is.listCard}>
            {filtered.map((issue, index) => (
              <Pressable key={issue.id} onPress={() => setSelectedId(issue.id)} accessibilityRole="button"
                style={({ pressed }) => [is.listRow, index === 0 && { borderTopWidth: 0 }, pressed && { backgroundColor: H.softBlue }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[is.rowTitle, { flexShrink: 1 }]} numberOfLines={1}>{issue.holder}</Text>
                      {issue.priority === 'High' ? <Text style={s.priority}>Priority</Text> : null}
                    </View>
                    <Text style={is.rowSub}>{issue.category}</Text>
                  </View>
                  <StatusPill label={issue.status} tone={statusTone[issue.status]} />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowMeta, { flexShrink: 1 }]}>{issue.certificateId}</Text>
                  <Text style={is.rowMeta}>{issue.submittedAt}</Text>
                </View>
                <Text style={is.rowSub} numberOfLines={2}>{issue.description}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Text style={[is.rowMeta, { textAlign: 'center' }]}>Review holder-submitted details and supporting documents before changing certificate records.</Text>
      </HolderScreen>

      <Dialog visible={!!selected} onClose={() => setSelectedId(null)} title={selected?.category ?? ''} subtitle={selected?.id}>
        {selected ? <IssueDetails issue={selected} onStatusChange={status => setIssueStatus(selected.id, status)} onClose={() => setSelectedId(null)} /> : null}
      </Dialog>
    </View>
  )
}

function IssueDetails({ issue, onStatusChange, onClose }: { issue: CertificateIssue; onStatusChange: (status: IssueStatus) => void; onClose: () => void }) {
  const router = useRouter()
  const { certificates } = useIssuerStore()
  const [note, showToast] = useState('')
  const linked = certificates.find(c => c.certificateId === issue.certificateId)
  const closed = issue.status === 'Resolved' || issue.status === 'Declined'

  return (
    <View style={{ gap: 14 }}>
      <StatusPill label={issue.status} tone={statusTone[issue.status]} />
      <Card style={s.box}>
        <Text style={s.boxLabel}>HOLDER</Text>
        <Text style={is.rowTitle}>{issue.holder}</Text>
        <Text style={is.rowSub} selectable>{issue.email}</Text>
      </Card>
      <Card style={s.box}>
        <Text style={s.boxLabel}>SUBMITTED</Text>
        <Text style={is.rowTitle}>{issue.submittedAt}</Text>
        <Text style={is.rowSub}>Request reference: {issue.id}</Text>
      </Card>
      <View style={s.related}>
        <Text style={s.boxLabel}>RELATED CERTIFICATE</Text>
        <Text style={is.rowTitle}>{issue.credential}</Text>
        <Text style={[is.mono, { color: H.brand }]}>{issue.certificateId}</Text>
        <LinkButton
          label="View certificate ↗"
          underline={false}
          onPress={() => {
            if (!linked) return showToast('This certificate is not in your local records (demo data).')
            onClose()
            router.push({ pathname: '/(issuer)/certificate-details', params: { id: linked.certificateId } })
          }}
        />
      </View>
      <View style={{ gap: 6 }}>
        <Text style={is.rowTitle}>Holder’s description</Text>
        <Text style={s.description}>{issue.description}</Text>
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={is.rowTitle}>Supporting proof</Text>
            <Text style={is.rowMeta}>Documents provided by the certificate holder</Text>
          </View>
          <Text style={is.rowMeta}>{issue.attachments.length} {issue.attachments.length === 1 ? 'file' : 'files'}</Text>
        </View>
        {issue.attachments.map(a => (
          <View key={a.name} style={s.attachment}>
            <Ionicons name={a.type === 'Image' ? 'image-outline' : 'document-text-outline'} size={18} color={a.type === 'Image' ? '#7C3AED' : H.rose} />
            <View style={{ flex: 1 }}>
              <Text style={is.rowTitle} numberOfLines={1}>{a.name}</Text>
              <Text style={is.rowMeta}>{a.type} · {a.size}</Text>
            </View>
            <Pressable onPress={() => showToast('Attachment preview is not connected in this UI demo.')} accessibilityLabel={`Download ${a.name}`} hitSlop={8}>
              <Ionicons name="download-outline" size={18} color={H.muted2} />
            </Pressable>
          </View>
        ))}
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: H.divider, paddingTop: 12, gap: 10 }}>
        <Text style={is.rowTitle}>Review decision</Text>
        {closed ? (
          <View style={[s.closed, { backgroundColor: issue.status === 'Resolved' ? H.greenBg : H.divider }]}>
            <Text style={{ flex: 1, fontWeight: '600', color: issue.status === 'Resolved' ? H.greenDark : H.muted }}>This request has been {issue.status.toLowerCase()}.</Text>
            <LinkButton label="Reopen" onPress={() => onStatusChange('Under review')} />
          </View>
        ) : (
          <>
            <Text style={is.rowSub}>Check the supporting proof against the original record before updating this request.</Text>
            <View style={is.actions}>
              {issue.status === 'New' ? <Button small variant="outline" icon="time-outline" label="Start review" onPress={() => onStatusChange('Under review')} /> : null}
              <Button small icon="checkmark" label="Resolve issue" onPress={() => onStatusChange('Resolved')} style={{ backgroundColor: '#059669', borderColor: '#059669' }} />
              <Button small variant="dangerOutline" label="Decline request" onPress={() => onStatusChange('Declined')} />
            </View>
          </>
        )}
      </View>
      {note ? <Banner tone="info">{note}</Banner> : null}
    </View>
  )
}

const s = StyleSheet.create({
  queue: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: H.border, backgroundColor: '#FFFFFF' },
  queueText: { fontSize: 13, fontWeight: '500', color: H.text2 },
  priority: { fontSize: 10, fontWeight: '700', color: H.rose, backgroundColor: H.roseBg, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  box: { padding: 14, gap: 3, backgroundColor: '#FAFBFD' },
  boxLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: H.muted3 },
  related: { borderWidth: 1, borderColor: '#DCE7FF', backgroundColor: '#F7F9FF', borderRadius: 12, padding: 14, gap: 4 },
  description: { fontSize: 14, color: H.text2, lineHeight: 21, borderWidth: 1, borderColor: H.divider, borderRadius: 12, padding: 12 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: H.border, borderRadius: 12, padding: 12 },
  closed: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 12 },
})

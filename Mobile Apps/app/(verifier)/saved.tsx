/** Saved certificates (website: /verifierdashboard/saved). Saves last until the app restarts. */
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Button, HolderScreen } from '@/components/dashboard/ui'
import { SearchBar } from '@/components/issuer/ui'
import { matchesRecord } from '@/components/verifier/records'
import { Heading, Panel, VERIFICATION_STATUS, v } from '@/components/verifier/ui'
import { useVerifierStore } from '@/components/verifier/VerifierStore'
import { MOCK_HISTORY, type VerificationHistoryItem } from '@/data/verifierMockData'

function RecordInfo({ item }: { item: VerificationHistoryItem }) {
  return (
    <View style={s.info}>
      <Text style={v.recordTitle} numberOfLines={1}>{item.certificateType}</Text>
      <Text style={v.mono} numberOfLines={1}>{item.certificateId}</Text>
      <Text style={v.small} numberOfLines={1}>{item.holderName} · {item.institution}</Text>
    </View>
  )
}

export default function SavedCertificates() {
  const { savedIds, setSaved } = useVerifierStore()
  const [search, setSearch] = useState('')
  const saved = MOCK_HISTORY.filter(item => savedIds.includes(item.id))
  const available = MOCK_HISTORY.filter(item => !savedIds.includes(item.id))
  const shown = saved.filter(item => matchesRecord(item, search))

  const remove = (id: string) => {
    setSaved(id, false)
    // The search box disappears with the last record, so don't leave a hidden filter behind.
    if (saved.length === 1) setSearch('')
  }

  return (
    <HolderScreen>
      <Heading eyebrow="Saved" icon="bookmark-outline" title="Saved certificates" subtitle="Keep useful verification records easy to find." />

      <Panel>
        <View style={{ gap: 4 }}>
          <Text style={v.sectionTitle}>Your saved records</Text>
          <Text style={v.small}>{saved.length} saved</Text>
        </View>
        {saved.length ? <SearchBar value={search} onChangeText={setSearch} placeholder="Search saved" /> : null}
        {shown.map(item => {
          const status = VERIFICATION_STATUS[item.status]
          return (
            <View key={item.id} style={[v.record, { gap: 12 }]}>
              <View style={s.row}>
                <View style={s.icon}><Ionicons name="bookmark" size={18} color={H.brand} /></View>
                <RecordInfo item={item} />
              </View>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={[s.status, { color: status.color, backgroundColor: status.bg }]}>{status.label}</Text>
                <Button label="Remove" variant="ghost" small onPress={() => remove(item.id)} />
              </View>
            </View>
          )
        })}
        {shown.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="bookmark-outline" size={24} color={H.muted3} />
            <Text style={s.emptyTitle}>{saved.length ? 'No matching records' : 'No saved certificates yet'}</Text>
            <Text style={[v.body, { textAlign: 'center' }]}>{saved.length ? 'Try another search.' : 'Save a record below to keep it handy.'}</Text>
          </View>
        ) : null}
      </Panel>

      <View style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <Text style={v.sectionTitle}>Recent verifications</Text>
          <Text style={v.body}>Save a record to add it to your collection.</Text>
        </View>
        {available.map(item => (
          <View key={item.id} style={[v.record, s.row]}>
            <RecordInfo item={item} />
            <Button label="Save" icon="bookmark-outline" variant="outline" small onPress={() => setSaved(item.id, true)} />
          </View>
        ))}
        {available.length === 0 ? <Text style={[v.record, v.body]}>All available sample records are saved.</Text> : null}
      </View>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  info: { flex: 1, minWidth: 0, gap: 2 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: H.soft, alignItems: 'center', justifyContent: 'center' },
  status: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, fontSize: 12, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 6, borderRadius: 16, backgroundColor: H.page, paddingHorizontal: 20, paddingVertical: 30 },
  emptyTitle: { marginTop: 4, fontSize: 15, fontWeight: '600', color: H.navy },
})

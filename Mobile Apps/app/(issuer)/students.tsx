import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Button, EmptyState, HolderScreen } from '@/components/dashboard/ui'
import { IconButton, PageHeader, Pagination, SearchBar, issuerStyles as is, paginate } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { AddRecipientDialog } from '@/components/issuer/dialogs'
import { formatDate } from '@/data/issuerMockData'

const PAGE_SIZE = 10

/** Website Students: recipients list with search, pagination, Add Recipient modal and certificate history. */
export default function Students() {
  const router = useRouter()
  const { recipients, addRecipient } = useIssuerStore()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [showAdd, setShowAdd] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return recipients.filter(r => !q || r.recipientName.toLowerCase().includes(q) || (r.institutionReference ?? '').toLowerCase().includes(q))
  }, [query, recipients])

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageHeader
          title="Students"
          description="Manage credential recipients. Each recipient can hold one or more certificates."
          action={{ label: 'Add Recipient', icon: 'person-add-outline', onPress: () => setShowAdd(true) }}
        />
        <SearchBar
          value={query}
          onChangeText={v => { setQuery(v); setPage(1) }}
          placeholder="Search by name or reference…"
          right={<IconButton icon="refresh" label="Refresh" disabled={refreshing} onPress={() => { setRefreshing(true); setTimeout(() => setRefreshing(false), 600) }} />}
        />

        {rows.length === 0 ? (
          <EmptyState>{query ? 'No recipients match your search.' : 'No recipients yet. Add one to get started.'}</EmptyState>
        ) : (
          <View style={is.listCard}>
            {paginate(rows, page, PAGE_SIZE).map((r, index) => (
              <View key={r.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowTitle, { flex: 1 }]}>{r.recipientName}</Text>
                  <Text style={is.rowMeta}>Added {formatDate(r.createdAt)}</Text>
                </View>
                {r.email ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Ionicons name="mail-outline" size={13} color={H.muted3} />
                    <Text style={[is.rowSub, { flexShrink: 1 }]}>{r.email}</Text>
                    {r.emailVerifiedAt
                      ? <Text style={{ fontSize: 12, fontWeight: '600', color: H.green }}>✓ Verified</Text>
                      : <Text style={is.rowMeta}>Unverified</Text>}
                  </View>
                ) : <Text style={is.rowMeta}>No email</Text>}
                <Text style={is.mono}>{r.institutionReference ?? '—'}</Text>
                <Button small variant="outline" icon="documents-outline" label="Certificates" style={{ alignSelf: 'flex-start', marginTop: 4 }}
                  onPress={() => router.push({ pathname: '/(issuer)/student-history', params: { id: String(r.id) } })} />
              </View>
            ))}
          </View>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} noun="recipients" onChange={setPage} />
      </HolderScreen>

      <AddRecipientDialog
        visible={showAdd}
        title="Add Recipient"
        onClose={() => setShowAdd(false)}
        onAdd={input => { addRecipient(input); setPage(1); setShowAdd(false) }}
      />
    </View>
  )
}

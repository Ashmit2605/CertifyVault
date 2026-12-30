import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Banner, Button, EmptyState, HolderScreen } from '@/components/dashboard/ui'
import { AddRecipientDialog } from '@/components/issuer/dialogs'
import { IconButton, PageHeader, Pagination, SearchBar, issuerStyles as is } from '@/components/issuer/ui'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import { createIssuerRecipientRecord, listIssuerRecipients } from '@/lib/api/issuerLifecycle'

const PAGE_SIZE = 10

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

export default function Students() {
  const router = useRouter()
  const requireToken = useApiToken()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [showAdd, setShowAdd] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const skipInitialSearch = useRef(true)
  const fetchRecipients = useCallback(
    (token: string) => listIssuerRecipients(token, query.trim() || undefined),
    [query],
  )
  const { data, loading, error, reload } = useApiQuery(fetchRecipients, 'Recipients could not be loaded.')
  const recipients = data ?? []
  const visible = useMemo(
    () => recipients.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [page, recipients],
  )

  useEffect(() => {
    if (skipInitialSearch.current) {
      skipInitialSearch.current = false
      return
    }
    const timer = setTimeout(() => {
      setPage(1)
      void reload()
    }, 300)
    return () => clearTimeout(timer)
  }, [query, reload])

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  const addRecipient = async (input: { recipientName: string; email: string | null; institutionReference: string | null }) => {
    await createIssuerRecipientRecord(await requireToken(), input)
    setShowAdd(false)
    setPage(1)
    setNotice('Recipient record created.')
    await reload()
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <PageHeader
          title="Students"
          description="Manage credential recipients. Each recipient can hold one or more certificates."
          action={{ label: 'Add Recipient', icon: 'person-add-outline', onPress: () => setShowAdd(true) }}
        />
        <SearchBar
          value={query}
          onChangeText={value => { setQuery(value); setPage(1); setNotice('') }}
          placeholder="Search by name or reference…"
          right={<IconButton icon="refresh" label="Refresh" disabled={refreshing || loading} onPress={() => void refresh()} />}
        />
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{error}</Banner>
            <Button small variant="outline" label="Retry loading recipients" onPress={() => void reload()} />
          </View>
        ) : null}
        {loading && !data ? <ActivityIndicator /> : null}
        {!loading && recipients.length === 0 ? (
          <EmptyState>{query ? 'No recipients match your search.' : 'No recipients yet. Add one to get started.'}</EmptyState>
        ) : null}
        {recipients.length > 0 ? (
          <View style={is.listCard}>
            {visible.map((recipient, index) => (
              <View key={recipient.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowTitle, { flex: 1 }]}>{recipient.recipientName}</Text>
                  <Text style={is.rowMeta}>Added {formatDate(recipient.createdAt)}</Text>
                </View>
                {recipient.email ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={[is.rowSub, { flexShrink: 1 }]}>{recipient.email}</Text>
                    {recipient.emailVerifiedAt
                      ? <Text style={{ fontSize: 12, fontWeight: '600', color: '#059669' }}>✓ Verified</Text>
                      : <Text style={is.rowMeta}>Unverified</Text>}
                  </View>
                ) : <Text style={is.rowMeta}>No email</Text>}
                <Text style={is.mono}>{recipient.institutionReference ?? '—'}</Text>
                <Button small variant="outline" icon="documents-outline" label="Certificates" style={{ alignSelf: 'flex-start', marginTop: 4 }}
                  onPress={() => router.push({ pathname: '/(issuer)/student-history', params: { id: String(recipient.id) } })} />
              </View>
            ))}
          </View>
        ) : null}
        <Pagination page={page} pageSize={PAGE_SIZE} total={recipients.length} noun="recipients" onChange={setPage} />
      </HolderScreen>

      <AddRecipientDialog
        visible={showAdd}
        title="Add Recipient"
        onClose={() => setShowAdd(false)}
        onAdd={addRecipient}
      />
    </View>
  )
}

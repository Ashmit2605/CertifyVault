import { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Banner, Button, EmptyState, HolderScreen, StatusPill } from '@/components/dashboard/ui'
import { PageHeader, Pagination, SearchBar, SegmentedTabs, SummaryTile, TileGrid, issuerStyles as is } from '@/components/issuer/ui'
import { useApiToken } from '@/lib/api/useApiQuery'
import {
  listAllCertificatesByStatus,
  type CertificateRecord,
} from '@/lib/api/certificates'

type Tab = 'Active Certificates' | 'Revoked'
const PAGE_SIZE = 10

function formatDate(value: string | null) {
  if (!value) return 'Not available'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export default function Revocations() {
  const router = useRouter()
  const requireToken = useApiToken()
  const [records, setRecords] = useState<CertificateRecord[]>([])
  const [tab, setTab] = useState<Tab>('Active Certificates')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const loadRecords = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const token = await requireToken()
      const [issued, pending, revoked] = await Promise.all([
        listAllCertificatesByStatus(token, 'issued'),
        listAllCertificatesByStatus(token, 'revocation_pending'),
        listAllCertificatesByStatus(token, 'revoked'),
      ])
      setRecords([...issued, ...pending, ...revoked])
    } catch (loadError) {
      setError(errorText(loadError, 'Certificates could not be loaded.'))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [requireToken])

  useFocusEffect(useCallback(() => {
    void loadRecords()
  }, [loadRecords]))

  const refresh = () => {
    setRefreshing(true)
    void loadRecords(true)
  }

  const rows = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase()
    return records
      .filter(record => tab === 'Active Certificates'
        ? record.status === 'issued' || record.status === 'revocation_pending'
        : record.status === 'revoked')
      .filter(record => [
        record.certificateId,
        record.studentName,
        record.title,
        record.course,
        record.revocationReason,
      ].some(value => value?.toLowerCase().includes(normalizedSearch)))
  }, [records, search, tab])

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const visibleRows = rows.slice((Math.min(page, pageCount) - 1) * PAGE_SIZE, Math.min(page, pageCount) * PAGE_SIZE)
  const open = (certificateId: string) => router.push({ pathname: '/(issuer)/revoke', params: { certId: certificateId } })

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <PageHeader title="Revocations" description="Revoke certificates and track those awaiting or completing withdrawal." />
      <TileGrid>
        <SummaryTile label="Total certificates" value={records.length} icon="documents-outline" tone="blue" />
        <SummaryTile label="Issued" value={records.filter(record => record.status === 'issued').length} icon="checkmark-circle-outline" tone="green" />
        <SummaryTile label="Revocation pending" value={records.filter(record => record.status === 'revocation_pending').length} icon="time-outline" tone="amber" />
        <SummaryTile label="Revoked" value={records.filter(record => record.status === 'revoked').length} icon="shield-outline" tone="rose" />
      </TileGrid>

      <SearchBar value={search} onChangeText={value => { setSearch(value); setPage(1) }} placeholder="Search certificate or student" />
      <SegmentedTabs<Tab>
        options={[{ value: 'Active Certificates', label: 'Active Certificates' }, { value: 'Revoked', label: 'Revoked' }]}
        value={tab}
        onChange={value => { setTab(value); setPage(1) }}
      />

      {error ? <Banner tone="error" action={<Button small label="Try again" variant="outline" onPress={() => void loadRecords()} />}>{error}</Banner> : null}
      {loading ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, padding: 28 }}>
          <ActivityIndicator />
          <Text style={is.rowMeta}>Loading revocations…</Text>
        </View>
      ) : rows.length === 0 ? (
        <EmptyState>{search.trim() ? 'No certificates match your search.' : 'No certificates in this list.'}</EmptyState>
      ) : (
        <View style={is.listCard}>
          {visibleRows.map((record, index) => (
            <View key={record.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={[is.rowTitle, { flex: 1 }]}>{record.certificateId}</Text>
                {record.status === 'revoked'
                  ? <StatusPill label="Revoked" tone="red" icon="ban" />
                  : record.status === 'revocation_pending'
                    ? <StatusPill label="Revocation pending" tone="amber" />
                    : <StatusPill label="Issued" tone="green" />}
              </View>
              <Text style={is.rowSub}>{record.studentName} · {record.title}</Text>
              {tab === 'Active Certificates'
                ? <Text style={is.rowMeta}>Issued on {formatDate(record.issuedAt ?? record.issueDate)}</Text>
                : <Text style={is.rowSub}>{record.revocationReason ?? 'Reason not available'}</Text>}
              {record.status === 'issued'
                ? <Button small variant="dangerOutline" icon="ban-outline" label="Revoke" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => open(record.certificateId)} />
                : record.status === 'revocation_pending'
                  ? <Button small variant="outline" icon="refresh" label="Check status" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => open(record.certificateId)} />
                  : <Text style={is.rowMeta}>Complete</Text>}
            </View>
          ))}
        </View>
      )}
      {!loading && !error ? <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} noun="certificates" onChange={setPage} /> : null}
    </HolderScreen>
  )
}

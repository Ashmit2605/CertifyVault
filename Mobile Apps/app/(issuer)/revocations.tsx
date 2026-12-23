import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Button, EmptyState, HolderScreen, StatusPill } from '@/components/dashboard/ui'
import { PageHeader, Pagination, SearchBar, SegmentedTabs, SummaryTile, TileGrid, issuerStyles as is, paginate } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDate } from '@/data/issuerMockData'

type Tab = 'active' | 'revoked'
const PAGE_SIZE = 10

/** Website Revocations: summary, Active / Revoked tabs and per-certificate revocation management. */
export default function Revocations() {
  const router = useRouter()
  const { certificates } = useIssuerStore()
  const [tab, setTab] = useState<Tab>('active')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const records = certificates.filter(c => c.status === 'issued' || c.status === 'revocation_pending' || c.status === 'revoked')
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return records
      .filter(r => (tab === 'active' ? r.status === 'issued' || r.status === 'revocation_pending' : r.status === 'revoked'))
      .filter(r => [r.certificateId, r.studentName, r.title, r.course, r.revocationReason].some(v => v?.toLowerCase().includes(q)))
  }, [records, search, tab])

  const open = (certId: string) => router.push({ pathname: '/(issuer)/revoke', params: { certId } })

  return (
    <HolderScreen>
      <PageHeader title="Revocations" description="Revoke certificates and track those awaiting or completing withdrawal." />
      <TileGrid>
        <SummaryTile label="Total certificates" value={records.length} icon="documents-outline" tone="blue" />
        <SummaryTile label="Issued" value={records.filter(r => r.status === 'issued').length} icon="checkmark-circle-outline" tone="green" />
        <SummaryTile label="Revocation pending" value={records.filter(r => r.status === 'revocation_pending').length} icon="time-outline" tone="amber" />
        <SummaryTile label="Revoked" value={records.filter(r => r.status === 'revoked').length} icon="shield-outline" tone="rose" />
      </TileGrid>

      <SearchBar value={search} onChangeText={v => { setSearch(v); setPage(1) }} placeholder="Search certificate or student" />
      <SegmentedTabs<Tab> options={[{ value: 'active', label: 'Active Certificates' }, { value: 'revoked', label: 'Revoked' }]} value={tab} onChange={t => { setTab(t); setPage(1) }} />

      {rows.length === 0 ? <EmptyState>{search.trim() ? 'No certificates match your search.' : 'No certificates in this list.'}</EmptyState> : (
        <View style={is.listCard}>
          {paginate(rows, page, PAGE_SIZE).map((r, index) => (
            <View key={r.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={[is.rowTitle, { flex: 1 }]}>{r.certificateId}</Text>
                {r.status === 'revoked' ? <StatusPill label="Revoked" tone="red" icon="ban" />
                  : r.status === 'revocation_pending' ? <StatusPill label="Revocation pending" tone="amber" />
                  : <StatusPill label="Issued" tone="green" />}
              </View>
              <Text style={is.rowSub}>{r.studentName} · {r.title}</Text>
              {tab === 'active'
                ? <Text style={is.rowMeta}>Issued on {formatDate(r.issuedAt ?? r.issueDate)}</Text>
                : <Text style={is.rowSub}>{r.revocationReason ?? 'Reason not available'}</Text>}
              {r.status === 'issued' ? <Button small variant="dangerOutline" icon="ban-outline" label="Revoke" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => open(r.certificateId)} />
                : r.status === 'revocation_pending' ? <Button small variant="outline" icon="refresh" label="Check status" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => open(r.certificateId)} />
                : <Text style={is.rowMeta}>Complete</Text>}
            </View>
          ))}
        </View>
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} noun="certificates" onChange={setPage} />
    </HolderScreen>
  )
}

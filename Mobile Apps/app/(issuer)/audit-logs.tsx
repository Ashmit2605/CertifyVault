import { useMemo, useState } from 'react'
import { Share, Text, View } from 'react-native'
import { SelectField } from '@/components/dashboard/overlays'
import { Button, EmptyState, HolderScreen } from '@/components/dashboard/ui'
import { PageHeader, Pagination, SearchBar, issuerStyles as is, paginate } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDateTime, type CertificateAuditRecord } from '@/data/issuerMockData'

const AUDIT_LOG_LIMIT = 100
const PAGE_SIZE = 10
const ALL = 'All actions'

const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`

/** Same CSV as the website's "Export CSV"; on mobile it opens the share sheet. */
function exportAuditLogs(logs: CertificateAuditRecord[]) {
  const rows = [
    ['Action', 'Certificate', 'Time', 'Metadata'],
    ...logs.map(log => [log.action, log.certificateId, log.createdAt, log.metadata == null ? '' : JSON.stringify(log.metadata)]),
  ]
  const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n')
  void Share.share({ title: 'certifyvault-issuer-audit-log.csv', message: csv })
}

/** Website Audit Logs: search, action filter, CSV export and a paginated log. */
export default function AuditLogs() {
  const { auditLogs } = useIssuerStore()
  const [query, setQuery] = useState('')
  const [actionFilter, setActionFilter] = useState(ALL)
  const [page, setPage] = useState(1)
  const logs = auditLogs.slice(0, AUDIT_LOG_LIMIT)

  const actions = useMemo(() => [...new Set(logs.map(l => l.action))].sort(), [logs])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return logs.filter(l =>
      (!q || l.action.toLowerCase().includes(q) || l.certificateId.toLowerCase().includes(q) || JSON.stringify(l.metadata ?? {}).toLowerCase().includes(q)) &&
      (actionFilter === ALL || l.action === actionFilter))
  }, [actionFilter, logs, query])

  return (
    <HolderScreen>
      <PageHeader title="Audit Logs" description="A record of certificate activity for your institution." />
      <SearchBar value={query} onChangeText={v => { setQuery(v); setPage(1) }} placeholder="Search action, certificate, or details…" />
      <SelectField label="Filter by action" value={actionFilter} options={[ALL, ...actions].map(a => ({ value: a, label: a }))} onChange={v => { setActionFilter(v); setPage(1) }} />
      <Button label="Export CSV" icon="download-outline" variant="outline" disabled={filtered.length === 0} onPress={() => exportAuditLogs(filtered)} style={{ alignSelf: 'flex-start' }} />

      {filtered.length === 0 ? <EmptyState>No matching audit log entries.</EmptyState> : (
        <View style={is.listCard}>
          {paginate(filtered, page, PAGE_SIZE).map((log, index) => (
            <View key={log.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
              <Text style={is.rowTitle}>{log.action}</Text>
              <Text style={is.mono}>{log.certificateId}</Text>
              <Text style={is.rowMeta}>{formatDateTime(log.createdAt)}</Text>
              <Text style={is.rowSub} numberOfLines={3} selectable>{log.metadata == null ? '—' : JSON.stringify(log.metadata)}</Text>
            </View>
          ))}
        </View>
      )}
      <Text style={is.rowMeta}>
        {filtered.length === 0 ? 'No audit entries to display.' : `${filtered.length} matching entries.`} The latest {AUDIT_LOG_LIMIT} audit events are loaded.
      </Text>
      <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} noun="entries" onChange={setPage} />
    </HolderScreen>
  )
}

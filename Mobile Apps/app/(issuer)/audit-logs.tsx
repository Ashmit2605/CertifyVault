import { useMemo, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { H } from '@/constants/dashboardTheme'
import { SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, EmptyState, HolderScreen } from '@/components/dashboard/ui'
import { PageHeader, Pagination, SearchBar, issuerStyles as is } from '@/components/issuer/ui'
import { useApiQuery } from '@/lib/api/useApiQuery'
import { getIssuerAuditLogs, type CertificateAuditRecord } from '@/lib/api/certificates'

const AUDIT_LOG_LIMIT = 100
const PAGE_SIZE = 10
const ALL_ACTIONS = 'All actions'

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`
}

function formatDateTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function metadataText(metadata: CertificateAuditRecord['metadata']) {
  return metadata === null ? '' : JSON.stringify(metadata)
}

export default function AuditLogs() {
  const fetchLogs = (token: string) => getIssuerAuditLogs(token, AUDIT_LOG_LIMIT)
  const { data, loading, error, reload } = useApiQuery(fetchLogs, 'Audit logs could not be loaded.')
  const logs = useMemo(() => data ?? [], [data])
  const [query, setQuery] = useState('')
  const [actionFilter, setActionFilter] = useState(ALL_ACTIONS)
  const [page, setPage] = useState(1)
  const [refreshing, setRefreshing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')

  const actions = useMemo(() => [...new Set(logs.map(log => log.action))].sort(), [logs])
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return logs.filter(log =>
      (!normalized ||
        log.action.toLowerCase().includes(normalized) ||
        log.certificateId.toLowerCase().includes(normalized) ||
        JSON.stringify(log.metadata ?? {}).toLowerCase().includes(normalized)) &&
      (actionFilter === ALL_ACTIONS || log.action === actionFilter),
    )
  }, [actionFilter, logs, query])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)))
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  const exportCsv = async () => {
    if (filtered.length === 0 || exporting) return
    setExporting(true)
    setExportError('')
    try {
      if (!FileSystem.cacheDirectory) throw new Error('Temporary file storage is unavailable on this device.')
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.')
      const rows = [
        ['Action', 'Certificate', 'Time', 'Metadata'],
        ...filtered.map(log => [log.action, log.certificateId, log.createdAt, metadataText(log.metadata)]),
      ]
      const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n')
      const uri = `${FileSystem.cacheDirectory}certifyvault-issuer-audit-log.csv`
      await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 })
      await Sharing.shareAsync(uri, {
        mimeType: 'text/csv',
        dialogTitle: 'Share issuer audit log CSV',
        UTI: 'public.comma-separated-values-text',
      })
    } catch (exportFailure) {
      setExportError(exportFailure instanceof Error ? exportFailure.message : 'The audit log CSV could not be shared.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <PageHeader title="Audit Logs" description="A record of certificate activity for your institution." />
      <SearchBar value={query} onChangeText={value => { setQuery(value); setPage(1) }} placeholder="Search action, certificate, or details…" />
      <SelectField<string>
        label="Filter by action"
        value={actionFilter}
        options={[ALL_ACTIONS, ...actions].map(action => ({ value: action, label: action }))}
        onChange={value => { setActionFilter(value); setPage(1) }}
      />
      <Button label={exporting ? 'Preparing CSV…' : 'Export CSV'} icon="download-outline" variant="outline"
        disabled={filtered.length === 0 || exporting} loading={exporting} onPress={() => void exportCsv()} style={{ alignSelf: 'flex-start' }} />
      {error ? (
        <View style={{ gap: 8 }}>
          <Banner tone="error">{error}</Banner>
          <Button small variant="outline" label="Retry loading audit logs" onPress={() => void reload()} />
        </View>
      ) : null}
      {exportError ? <Banner tone="error">{exportError}</Banner> : null}
      {loading && !data ? <ActivityIndicator color={H.brand} /> : null}
      {!loading && !error && filtered.length === 0 ? <EmptyState>No matching audit log entries.</EmptyState> : null}
      {visible.length > 0 ? (
        <View style={is.listCard}>
          {visible.map((log, index) => (
            <View key={log.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
              <Text style={is.rowTitle}>{log.action}</Text>
              <Text style={is.mono}>{log.certificateId}</Text>
              <Text style={is.rowMeta}>{formatDateTime(log.createdAt)}</Text>
              <Text style={is.rowSub} numberOfLines={3} selectable>{log.metadata === null ? '—' : JSON.stringify(log.metadata)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={is.rowMeta}>
        {filtered.length === 0 ? 'No audit entries to display.' : `${filtered.length} matching entries.`} The latest {AUDIT_LOG_LIMIT} audit events are loaded.
      </Text>
      <Pagination page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} noun="entries" onChange={setPage} />
    </HolderScreen>
  )
}

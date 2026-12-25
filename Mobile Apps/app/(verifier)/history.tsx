/**
 * Verification history (website: /verifierdashboard/history). Search and the
 * status chips are mobile additions; the website shows the plain list.
 */
import { useEffect, useRef, useState } from 'react'
import { RefreshControl, ScrollView } from 'react-native'
import { Banner, Chip, EmptyState, HolderScreen } from '@/components/dashboard/ui'
import { SearchBar } from '@/components/issuer/ui'
import RecentVerifications from '@/components/verifier/RecentVerifications'
import { matchesRecord } from '@/components/verifier/records'
import { Heading, VERIFICATION_STATUS } from '@/components/verifier/ui'
import type { VerificationHistoryItem, VerificationMethod, VerificationStatus } from '@/data/verifierMockData'
import { listVerifierReports } from '@/lib/api/verification'
import { useApiQuery } from '@/lib/api/useApiQuery'

const FILTERS: (VerificationStatus | 'all')[] = ['all', 'verified', 'review', 'failed']

export default function VerificationHistory() {
  const [filter, setFilter] = useState<VerificationStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const previousQuery = useRef(`${filter}\u0000${search}`)
  const { data, loading, error, reload } = useApiQuery(
    token => listVerifierReports(token, { search: search.trim() || undefined, status: filter, pageSize: 100 }).then(result => result.reports),
    'Could not load verification history.',
  )
  const records: VerificationHistoryItem[] = (data ?? []).map(report => ({
    id: String(report.id),
    certificateId: report.certificateId ?? report.reportRef,
    certificateType: report.certificateTitle ?? report.overallOutcome.replaceAll('_', ' '),
    holderName: report.studentName ?? '—',
    institution: report.institutionName ?? '—',
    status: report.uiStatus,
    trustScore: report.authenticityScore ?? 0,
    verifiedAt: new Date(report.createdAt).toLocaleDateString(),
    method: (report.verificationMode === 'ocr_document' ? 'upload' : report.verificationMode === 'qr_signed' ? 'qr' : 'id') as VerificationMethod,
  })).filter(item => matchesRecord(item, search))

  useEffect(() => {
    const query = `${filter}\u0000${search}`
    if (previousQuery.current === query) return
    previousQuery.current = query
    const timer = setTimeout(() => void reload(), 200)
    return () => clearTimeout(timer)
  }, [search, filter, reload])

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}>
      <Heading title="Verification history" />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <SearchBar value={search} onChangeText={setSearch} placeholder="Search history" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
        {FILTERS.map(value => (
          <Chip key={value} label={value === 'all' ? 'All' : VERIFICATION_STATUS[value].label} active={filter === value} onPress={() => setFilter(value)} />
        ))}
      </ScrollView>
      {records.length ? <RecentVerifications items={records} /> : <EmptyState>No matching records. Try another search or filter.</EmptyState>}
    </HolderScreen>
  )
}

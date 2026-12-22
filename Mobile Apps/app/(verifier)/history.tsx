/**
 * Verification history (website: /verifierdashboard/history). Search and the
 * status chips are mobile additions; the website shows the plain list.
 */
import { useState } from 'react'
import { ScrollView } from 'react-native'
import { Chip, EmptyState, HolderScreen } from '@/components/dashboard/ui'
import { SearchBar } from '@/components/issuer/ui'
import RecentVerifications from '@/components/verifier/RecentVerifications'
import { matchesRecord } from '@/components/verifier/records'
import { Heading, VERIFICATION_STATUS } from '@/components/verifier/ui'
import { MOCK_HISTORY, type VerificationStatus } from '@/data/verifierMockData'

const FILTERS: (VerificationStatus | 'all')[] = ['all', 'verified', 'review', 'failed']

export default function VerificationHistory() {
  const [filter, setFilter] = useState<VerificationStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const records = MOCK_HISTORY.filter(item => (filter === 'all' || item.status === filter) && matchesRecord(item, search))

  return (
    <HolderScreen>
      <Heading title="Verification history" />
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

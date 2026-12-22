/** Verifier Dashboard (website: /verifierdashboard). */
import { HolderScreen } from '@/components/dashboard/ui'
import ActivityChart from '@/components/verifier/ActivityChart'
import RecentVerifications from '@/components/verifier/RecentVerifications'
import StatsBar from '@/components/verifier/StatsBar'
import { Heading } from '@/components/verifier/ui'
import { MOCK_CHART_DATA, MOCK_HISTORY, MOCK_STATS } from '@/data/verifierMockData'

export default function VerifierDashboard() {
  return (
    <HolderScreen>
      <Heading title="Verifier Dashboard" subtitle="Review your certificate verification activity." />
      <StatsBar stats={MOCK_STATS} />
      <ActivityChart data={MOCK_CHART_DATA} />
      <RecentVerifications items={MOCK_HISTORY} limit={4} />
    </HolderScreen>
  )
}

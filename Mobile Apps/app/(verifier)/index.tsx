/** Live verifier dashboard backed by the shared verification report API. */
import { RefreshControl } from 'react-native'
import { Banner, HolderScreen } from '@/components/dashboard/ui'
import ActivityChart from '@/components/verifier/ActivityChart'
import RecentVerifications from '@/components/verifier/RecentVerifications'
import StatsBar from '@/components/verifier/StatsBar'
import { Heading } from '@/components/verifier/ui'
import { getVerifierDashboard } from '@/lib/api/verification'
import { useApiQuery } from '@/lib/api/useApiQuery'
import type { VerificationHistoryItem } from '@/data/verifierMockData'

export default function VerifierDashboard() {
  const { data, loading, error, reload } = useApiQuery(
    token => getVerifierDashboard(token),
    'Could not load verifier dashboard.',
  )

  const recent: VerificationHistoryItem[] = (data?.recent ?? []).map(report => ({
    id: String(report.id),
    certificateId: report.certificateId ?? report.reportRef,
    certificateType: report.certificateTitle ?? report.overallOutcome.replaceAll('_', ' '),
    holderName: report.studentName ?? '—',
    institution: report.institutionName ?? '—',
    status: report.uiStatus,
    trustScore: report.authenticityScore ?? 0,
    verifiedAt: new Date(report.createdAt).toLocaleDateString(),
    method: report.verificationMode === 'ocr_document' ? 'upload' : report.verificationMode === 'qr_signed' ? 'qr' : 'id',
  }))

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} />}>
      <Heading title="Verifier Dashboard" subtitle="Review your certificate verification activity." />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <StatsBar stats={data?.stats ?? { total: 0, verified: 0, review: 0, failed: 0 }} />
      <ActivityChart data={data?.activity ?? []} />
      <RecentVerifications items={recent} limit={4} />
    </HolderScreen>
  )
}

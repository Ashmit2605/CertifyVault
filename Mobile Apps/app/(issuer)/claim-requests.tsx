import { useState } from 'react'
import { Text, View } from 'react-native'
import { H } from '@/constants/dashboardTheme'
import { Banner, Button, Card, EmptyState, HolderScreen, PageTitle, StatusPill, TextField } from '@/components/dashboard/ui'
import { issuerStyles as is } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDateTime } from '@/data/issuerMockData'

/** Website IssuerClaims ("Credential claims"): review institution-search claim requests. */
export default function ClaimRequests() {
  const { claims, decideClaim } = useIssuerStore()
  const [reasons, setReasons] = useState<Record<number, string>>({})
  const [busyClaim, setBusyClaim] = useState<number | null>(null)
  const [error, setError] = useState('')

  const decide = (claimId: number, decision: 'approve' | 'reject') => {
    const reason = reasons[claimId]?.trim() ?? ''
    if (reason.length < 10) {
      setError('Enter at least 10 characters explaining the review decision.')
      return
    }
    setBusyClaim(claimId)
    setError('')
    setTimeout(() => {
      decideClaim(claimId, decision, reason)
      setReasons(current => ({ ...current, [claimId]: '' }))
      setBusyClaim(null)
    }, 800)
  }

  const pending = claims.filter(c => c.status === 'requested')

  return (
    <HolderScreen>
      <PageTitle title="Credential claims" subtitle="Review institution-discovered holder requests before granting wallet access." />
      {error ? <Banner tone="error">{error}</Banner> : null}

      {claims.length === 0 ? <EmptyState>No claim requests have been submitted.</EmptyState> : claims.map(claim => {
        const reviewable = claim.status === 'requested' && claim.claimMethod === 'institution_search'
        return (
          <Card key={claim.id} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={is.cardTitle}>{claim.title}</Text>
                <Text style={is.rowSub}>{claim.studentName} · {claim.certificateId}</Text>
                <Text style={is.rowMeta}>{claim.claimMethod.replaceAll('_', ' ')} · {formatDateTime(claim.createdAt)}</Text>
              </View>
              <StatusPill
                label={claim.status}
                tone={claim.status === 'claimed' ? 'green' : claim.status === 'rejected' ? 'red' : 'amber'}
                icon={claim.status === 'claimed' ? 'checkmark-circle' : 'shield-outline'}
              />
            </View>
            {claim.evidenceCategory ? <Text style={is.rowSub}>Evidence: {claim.evidenceCategory}</Text> : null}
            {claim.decisionReason ? <Text style={is.rowSub}>Review note: {claim.decisionReason}</Text> : null}
            {reviewable ? (
              <View style={{ borderTopWidth: 1, borderTopColor: H.divider, paddingTop: 12, gap: 10 }}>
                <TextField
                  label="Decision rationale"
                  multiline
                  maxLength={1000}
                  value={reasons[claim.id] ?? ''}
                  onChangeText={value => setReasons(current => ({ ...current, [claim.id]: value }))}
                  placeholder="Record the evidence and reason for your decision."
                />
                <View style={is.actions}>
                  <Button small label="Approve claim" loading={busyClaim === claim.id} disabled={busyClaim !== null} onPress={() => decide(claim.id, 'approve')} style={{ backgroundColor: '#059669', borderColor: '#059669' }} />
                  <Button small label="Reject claim" variant="dangerOutline" disabled={busyClaim !== null} onPress={() => decide(claim.id, 'reject')} />
                </View>
              </View>
            ) : null}
          </Card>
        )
      })}
      {pending.length > 0 ? <Text style={is.rowMeta}>Only institution-reference matches submitted by signed-in holders can be reviewed here.</Text> : null}
    </HolderScreen>
  )
}

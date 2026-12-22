import { useState } from 'react'
import { Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ConfirmModal, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, EmptyState, HolderScreen, LinkButton, TextField } from '@/components/dashboard/ui'
import { StepList, issuerStyles as is } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { REVOKE_REASONS, formatDate } from '@/data/issuerMockData'

/**
 * Website RevocationDialog (also the /revocations/:certId route), shown as a
 * full screen on mobile: reason picker, notes, confirmation and status steps.
 */
export default function RevokeCertificate() {
  const router = useRouter()
  const { certId } = useLocalSearchParams<{ certId?: string }>()
  const { certificates, revokeCertificate, retryRevocation } = useIssuerStore()
  const record = certificates.find(c => c.certificateId === certId)
  const [reason, setReason] = useState(REVOKE_REASONS[0])
  const [notes, setNotes] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [seenCert, setSeenCert] = useState(certId)

  // Reset the form when another certificate is opened.
  if (seenCert !== certId) {
    setSeenCert(certId)
    setReason(REVOKE_REASONS[0])
    setNotes('')
    setNotice('')
  }

  const back = () => router.navigate('/(issuer)/revocations')

  if (!record) {
    return (
      <HolderScreen>
        <LinkButton label="← Back to revocations" onPress={back} underline={false} />
        <EmptyState>{certId ? 'The selected certificate could not be loaded.' : 'Certificate ID is missing.'}</EmptyState>
      </HolderScreen>
    )
  }

  const fullReason = notes.trim() ? `${reason}: ${notes.trim()}` : reason
  const revoked = record.status === 'revoked'
  const pending = record.status === 'revocation_pending'
  const steps = [
    { label: 'Certificate loaded', done: true },
    { label: 'Revocation submitted', done: pending || revoked },
    { label: 'Blockchain confirmation', done: revoked },
    { label: 'Verification reflects revoked status', done: revoked },
  ]

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <LinkButton label="← Back to revocations" onPress={back} underline={false} />
        <View>
          <Text style={{ fontSize: 20, fontWeight: '700', color: '#000F3E' }}>Certificate {record.certificateId}</Text>
          <Text style={is.rowSub}>Manage revocation for {record.studentName}</Text>
        </View>
        {notice ? <Banner tone="success">{notice}</Banner> : null}

        {revoked ? (
          <Banner tone="error">This certificate has been revoked.{'\n'}{record.revocationReason ?? 'No reason recorded.'}</Banner>
        ) : pending ? (
          <Banner
            tone="warning"
            action={<Button small label={busy ? 'Checking...' : 'Check / retry revocation'} icon="refresh" loading={busy} style={{ alignSelf: 'flex-start', backgroundColor: '#D97706', borderColor: '#D97706' }}
              onPress={() => {
                setBusy(true)
                setTimeout(() => { retryRevocation(record.certificateId); setBusy(false); setNotice('Certificate revocation confirmed on the blockchain.') }, 1000)
              }} />}
          >
            Revocation is awaiting blockchain confirmation. Check the transaction status or retry if the submission failed.
          </Banner>
        ) : record.status === 'issued' ? (
          <Card style={{ gap: 14 }}>
            <View style={is.softBox}>
              <Text style={is.rowTitle}>{record.title}</Text>
              <Text style={is.rowSub}>{record.studentName} · {record.course}</Text>
              <Text style={is.rowMeta}>Issued {formatDate(record.issuedAt ?? record.issueDate)}</Text>
            </View>
            <SelectField label="Reason for revocation" value={reason} options={REVOKE_REASONS.map(r => ({ value: r, label: r }))} onChange={setReason} disabled={busy} />
            <TextField label="Additional details" optional multiline maxLength={900} value={notes} onChangeText={setNotes} placeholder="Add context for the revocation audit log." editable={!busy} />
            <Button label="Revoke certificate" icon="ban-outline" variant="danger" disabled={busy} onPress={() => setConfirmOpen(true)} />
          </Card>
        ) : (
          <Banner tone="info">This certificate is not in a state that can be revoked. Current status: {record.status.replaceAll('_', ' ')}.</Banner>
        )}

        <Card style={{ gap: 14 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: '#000F3E', letterSpacing: 0.6 }}>REVOCATION STATUS</Text>
          <StepList steps={steps} />
        </Card>
      </HolderScreen>

      <ConfirmModal
        visible={confirmOpen}
        title={`Revoke ${record.certificateId}?`}
        message={`This action cannot be undone. The revocation will take effect after blockchain confirmation.\n\nReason: ${fullReason}`}
        confirmLabel="Confirm revocation"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false)
          setBusy(true)
          setTimeout(() => {
            revokeCertificate(record.certificateId, fullReason)
            setBusy(false)
            setNotice('Revocation submitted and awaiting blockchain confirmation.')
          }, 900)
        }}
      />
    </View>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { ConfirmModal, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, EmptyState, HolderScreen, LinkButton, TextField } from '@/components/dashboard/ui'
import { StepList, issuerStyles as is } from '@/components/issuer/ui'
import { useApiToken } from '@/lib/api/useApiQuery'
import {
  getCertificate,
  retryRevocation,
  revokeCertificate,
  type CertificateRecord,
} from '@/lib/api/certificates'

const REVOKE_REASONS = [
  'Incorrect information',
  'Certificate issued in error',
  'Fraud identified',
  'Duplicate certificate',
  'Student disciplinary or legal reason',
]

function formatDate(value: string | null) {
  if (!value) return 'Not available'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export default function RevokeCertificate() {
  const router = useRouter()
  const requireToken = useApiToken()
  const { certId } = useLocalSearchParams<{ certId?: string }>()
  const [record, setRecord] = useState<CertificateRecord | null>(null)
  const [reason, setReason] = useState(REVOKE_REASONS[0])
  const [notes, setNotes] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadCertificate = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    if (!certId) {
      setRecord(null)
      setError('Certificate ID is missing.')
      setLoading(false)
      setRefreshing(false)
      return
    }
    try {
      setRecord(await getCertificate(await requireToken(), certId))
    } catch (loadError) {
      setError(errorText(loadError, 'The selected certificate could not be loaded.'))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [certId, requireToken])

  useFocusEffect(useCallback(() => {
    void loadCertificate()
  }, [loadCertificate]))

  useEffect(() => {
    setReason(REVOKE_REASONS[0])
    setNotes('')
    setNotice('')
    setConfirmOpen(false)
  }, [certId])

  const refresh = () => {
    setRefreshing(true)
    void loadCertificate(true)
  }

  const handleRetry = async () => {
    if (!record || record.status !== 'revocation_pending') return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await retryRevocation(await requireToken(), record.certificateId)
      setRecord(updated)
      setNotice(
        updated.status === 'revoked'
          ? 'Certificate revocation confirmed on the blockchain.'
          : 'Revocation is still awaiting blockchain confirmation.',
      )
      await loadCertificate(true)
    } catch (retryError) {
      setError(errorText(retryError, 'Revocation status could not be checked.'))
    } finally {
      setBusy(false)
    }
  }

  const fullReason = notes.trim() ? `${reason}: ${notes.trim()}` : reason

  const handleConfirm = async () => {
    if (!record || record.status !== 'issued') return
    if (fullReason.trim().length < 10 || fullReason.trim().length > 1000) {
      setError('A revocation reason of 10 to 1000 characters is required.')
      setConfirmOpen(false)
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await revokeCertificate(await requireToken(), record.certificateId, fullReason)
      setRecord(updated)
      setConfirmOpen(false)
      setNotice(
        updated.status === 'revoked'
          ? 'Certificate revocation confirmed on the blockchain.'
          : 'Revocation submitted and awaiting blockchain confirmation.',
      )
      await loadCertificate(true)
    } catch (revokeError) {
      setConfirmOpen(false)
      setError(errorText(revokeError, 'Certificate could not be revoked.'))
    } finally {
      setBusy(false)
    }
  }

  const back = () => router.navigate('/(issuer)/revocations')
  const revoked = record?.status === 'revoked'
  const pending = record?.status === 'revocation_pending'
  const steps = [
    { label: 'Certificate loaded', done: !!record },
    { label: 'Revocation submitted', done: !!pending || !!revoked },
    { label: 'Blockchain confirmation', done: !!revoked },
    { label: 'Verification reflects revoked status', done: !!revoked },
  ]

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <LinkButton label="← Back to revocations" onPress={back} underline={false} />
        {error ? <Banner tone="error" action={<Button small label="Try again" variant="outline" onPress={() => void loadCertificate()} />}>{error}</Banner> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {loading ? (
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, padding: 28 }}>
            <ActivityIndicator />
            <Text style={is.rowMeta}>Loading certificate…</Text>
          </View>
        ) : !record ? (
          <EmptyState>{error || 'The selected certificate could not be loaded.'}</EmptyState>
        ) : (
          <>
            <View>
              <Text style={{ fontSize: 20, fontWeight: '700', color: '#000F3E' }}>Certificate {record.certificateId}</Text>
              <Text style={is.rowSub}>Manage revocation for {record.studentName}</Text>
            </View>

            {revoked ? (
              <Banner tone="error">This certificate has been revoked.{'\n'}{record.revocationReason ?? 'No reason recorded.'}</Banner>
            ) : pending ? (
              <Banner
                tone="warning"
                action={(
                  <Button
                    small
                    label={busy ? 'Checking…' : 'Check / retry revocation'}
                    icon="refresh"
                    loading={busy}
                    disabled={busy}
                    onPress={() => void handleRetry()}
                  />
                )}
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
                <SelectField
                  label="Reason for revocation"
                  value={reason}
                  options={REVOKE_REASONS.map(value => ({ value, label: value }))}
                  onChange={setReason}
                  disabled={busy}
                />
                <TextField
                  label="Additional details"
                  optional
                  multiline
                  maxLength={900}
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Add context for the revocation audit log."
                  editable={!busy}
                />
                <Button label="Revoke certificate" icon="ban-outline" variant="danger" disabled={busy} onPress={() => setConfirmOpen(true)} />
              </Card>
            ) : (
              <Banner tone="info">This certificate is not in a state that can be revoked. Current status: {record.status.replaceAll('_', ' ')}.</Banner>
            )}

            <Card style={{ gap: 14 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#000F3E', letterSpacing: 0.6 }}>REVOCATION STATUS</Text>
              <StepList steps={steps} />
            </Card>
          </>
        )}
      </HolderScreen>

      {record ? (
        <ConfirmModal
          visible={confirmOpen}
          title={`Revoke ${record.certificateId}?`}
          message={`This action cannot be undone. The revocation will take effect after blockchain confirmation.\n\nReason: ${fullReason}`}
          confirmLabel="Confirm revocation"
          busy={busy}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => { void handleConfirm() }}
        />
      ) : null}
    </View>
  )
}

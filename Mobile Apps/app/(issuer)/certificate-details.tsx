import { useCallback, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { Banner, Button, Card, EmptyState, HolderScreen, LinkButton, useToast } from '@/components/dashboard/ui'
import { CertStatusPill, issuerStyles as is } from '@/components/issuer/ui'
import { CertificateDetailFields, RevokeReasonDialog } from '@/components/issuer/dialogs'
import { useApiToken } from '@/lib/api/useApiQuery'
import {
  downloadAndShareCertificatePdf,
  getCertificate,
  retryRegistration,
  retryRevocation,
  revokeCertificate,
  type CertificateRecord,
} from '@/lib/api/certificates'

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export default function CertificateDetails() {
  const router = useRouter()
  const requireToken = useApiToken()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const [certificate, setCertificate] = useState<CertificateRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [toast, showToast] = useToast()

  const loadCertificate = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    if (!id) {
      setCertificate(null)
      setError('Certificate ID is missing.')
      setLoading(false)
      setRefreshing(false)
      return
    }
    try {
      setCertificate(await getCertificate(await requireToken(), id))
    } catch (loadError) {
      setError(errorText(loadError, 'Certificate could not be loaded.'))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [id, requireToken])

  useFocusEffect(useCallback(() => {
    void loadCertificate()
  }, [loadCertificate]))

  const refresh = () => {
    setRefreshing(true)
    void loadCertificate(true)
  }

  const runCertificateAction = async (
    action: (token: string, certificateId: string) => Promise<CertificateRecord>,
    successMessage: (updated: CertificateRecord) => string,
  ) => {
    if (!certificate) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await action(await requireToken(), certificate.certificateId)
      setCertificate(updated)
      setNotice(successMessage(updated))
      await loadCertificate(true)
    } catch (actionError) {
      setError(errorText(actionError, 'The certificate action could not be completed.'))
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async () => {
    if (!certificate) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await downloadAndShareCertificatePdf(await requireToken(), certificate.certificateId)
      showToast(`${certificate.certificateId}.pdf saved and ready to share.`)
    } catch (downloadError) {
      setError(errorText(downloadError, 'Certificate download failed.'))
    } finally {
      setBusy(false)
    }
  }

  const handleRevoke = async (reason: string) => {
    if (!certificate) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await revokeCertificate(await requireToken(), certificate.certificateId, reason)
      setRevokeOpen(false)
      setNotice('Revocation submitted and awaiting blockchain confirmation.')
      await loadCertificate(true)
    } catch (revokeError) {
      setError(errorText(revokeError, 'Certificate could not be revoked.'))
      throw revokeError
    } finally {
      setBusy(false)
    }
  }

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/(issuer)/certificates'))

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <LinkButton label="← Back to certificates" onPress={back} underline={false} />
        {error ? <Banner tone="error" action={<Button small label="Try again" variant="outline" onPress={() => void loadCertificate()} />}>{error}</Banner> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {loading ? (
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, padding: 28 }}>
            <ActivityIndicator />
            <Text style={is.rowMeta}>Loading certificate…</Text>
          </View>
        ) : !certificate ? (
          <EmptyState>{error || `Certificate ${id ?? ''} could not be found.`}</EmptyState>
        ) : (
          <>
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 22, fontWeight: '700', color: '#000F3E' }}>Certificate details</Text>
              <Text style={is.mono} selectable>{certificate.certificateId}</Text>
              <CertStatusPill status={certificate.status} />
            </View>

            {certificate.status === 'registration_failed' ? <Banner tone="error">Registration failed. The private PDF is not available until confirmation.</Banner> : null}
            {certificate.status === 'pending_registration' ? <Banner tone="warning">Registration submitted. The certificate is not issued until confirmation.</Banner> : null}
            {certificate.status === 'revocation_pending' ? <Banner tone="warning">Revocation is awaiting blockchain confirmation.</Banner> : null}

            <Card>
              <CertificateDetailFields cert={certificate} />
            </Card>

            <View style={is.actions}>
              {certificate.status === 'issued' || certificate.status === 'revoked' ? (
                <Button label={busy ? 'Downloading…' : 'Download PDF'} icon="download-outline" variant="outline" loading={busy} disabled={busy} onPress={() => void handleDownload()} />
              ) : null}
              {certificate.status === 'registration_failed' || certificate.status === 'pending_registration' ? (
                <Button
                  label={busy ? 'Retrying…' : 'Retry registration'}
                  icon="refresh"
                  loading={busy}
                  disabled={busy}
                  onPress={() => void runCertificateAction(
                    retryRegistration,
                    updated => updated.status === 'issued' ? 'Blockchain registration confirmed.' : 'Registration is still pending or failed.',
                  )}
                />
              ) : null}
              {certificate.status === 'revocation_pending' ? (
                <Button
                  label={busy ? 'Checking…' : 'Check / retry revocation'}
                  icon="refresh"
                  loading={busy}
                  disabled={busy}
                  onPress={() => void runCertificateAction(
                    retryRevocation,
                    updated => updated.status === 'revoked' ? 'Certificate revocation confirmed on the blockchain.' : 'Revocation is still awaiting blockchain confirmation.',
                  )}
                />
              ) : null}
              {certificate.status === 'issued' ? <Button label="Revoke" icon="ban-outline" variant="dangerOutline" disabled={busy} onPress={() => setRevokeOpen(true)} /> : null}
            </View>
          </>
        )}
      </HolderScreen>

      <RevokeReasonDialog
        certificateId={revokeOpen && certificate?.status === 'issued' ? certificate.certificateId : null}
        onClose={() => setRevokeOpen(false)}
        onConfirm={handleRevoke}
      />
      {toast}
    </View>
  )
}

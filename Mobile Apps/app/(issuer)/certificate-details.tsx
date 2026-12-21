import { useState } from 'react'
import { Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Banner, Button, Card, EmptyState, HolderScreen, LinkButton, useToast } from '@/components/dashboard/ui'
import { CertStatusPill, issuerStyles as is } from '@/components/issuer/ui'
import { CertificateDetailFields, RevokeReasonDialog } from '@/components/issuer/dialogs'
import { useIssuerStore } from '@/components/issuer/IssuerStore'

/**
 * Website Certificates "Certificate details" modal, as a full screen on
 * mobile, with the row actions (download, retry, revoke) underneath.
 */
export default function CertificateDetails() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const { certificates, retryRegistration, retryRevocation, revokeCertificate } = useIssuerStore()
  const cert = certificates.find(c => c.certificateId === id)
  const [busy, setBusy] = useState(false)
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [toast, showToast] = useToast()

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/(issuer)/certificates'))

  if (!cert) {
    return (
      <HolderScreen>
        <LinkButton label="← Back to certificates" onPress={back} underline={false} />
        <EmptyState>Certificate {id ?? ''} could not be found.</EmptyState>
      </HolderScreen>
    )
  }

  const run = (action: () => void, message: string) => {
    setBusy(true)
    setTimeout(() => {
      action()
      setBusy(false)
      setNotice(message)
    }, 900)
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <LinkButton label="← Back to certificates" onPress={back} underline={false} />
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: '#000F3E' }}>Certificate details</Text>
          <Text style={is.mono} selectable>{cert.certificateId}</Text>
          <CertStatusPill status={cert.status} />
        </View>

        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {cert.status === 'registration_failed' ? <Banner tone="error">Registration failed. The private PDF is not available until confirmation.</Banner> : null}
        {cert.status === 'pending_registration' ? <Banner tone="warning">Registration submitted. The certificate is not issued until confirmation.</Banner> : null}
        {cert.status === 'revocation_pending' ? <Banner tone="warning">Revocation is awaiting blockchain confirmation.</Banner> : null}

        <Card>
          <CertificateDetailFields cert={cert} />
        </Card>

        <View style={is.actions}>
          {cert.status === 'issued' || cert.status === 'revoked' ? (
            <Button label="Download PDF" icon="download-outline" variant="outline" onPress={() => showToast(`${cert.certificateId}.pdf downloaded (demo)`)} />
          ) : null}
          {cert.status === 'registration_failed' || cert.status === 'pending_registration' ? (
            <Button label={busy ? 'Retrying…' : 'Retry registration'} icon="refresh" loading={busy}
              onPress={() => run(() => retryRegistration(cert.certificateId), 'Blockchain registration confirmed.')} />
          ) : null}
          {cert.status === 'revocation_pending' ? (
            <Button label={busy ? 'Checking…' : 'Check / retry revocation'} icon="refresh" loading={busy}
              onPress={() => run(() => retryRevocation(cert.certificateId), 'Certificate revocation confirmed on the blockchain.')} />
          ) : null}
          {cert.status === 'issued' ? <Button label="Revoke" icon="ban-outline" variant="dangerOutline" onPress={() => setRevokeOpen(true)} /> : null}
        </View>
      </HolderScreen>

      <RevokeReasonDialog
        certificateId={revokeOpen ? cert.certificateId : null}
        onClose={() => setRevokeOpen(false)}
        onConfirm={reason => {
          revokeCertificate(cert.certificateId, reason)
          setRevokeOpen(false)
          setNotice('Revocation submitted and awaiting blockchain confirmation.')
        }}
      />
      {toast}
    </View>
  )
}

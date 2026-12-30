import { useCallback, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, EmptyState, HolderScreen, LinkButton } from '@/components/dashboard/ui'
import { PageHeader, issuerStyles as is } from '@/components/issuer/ui'
import { CertificateDetailFields } from '@/components/issuer/dialogs'
import { getCertificate, type CertificateRecord } from '@/lib/api/certificates'
import { listIssuerRecipients, listRecipientCertificates, type IssuerRecipient, type RecipientCertificate } from '@/lib/api/issuerLifecycle'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

export default function StudentCertificateHistory() {
  const router = useRouter()
  const requireToken = useApiToken()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selected, setSelected] = useState<CertificateRecord | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const loadHistory = useCallback(async (token: string) => {
    const recipientId = Number(id)
    if (!Number.isSafeInteger(recipientId) || recipientId < 1) throw new Error('Invalid recipient.')
    const [recipients, certificates] = await Promise.all([
      listIssuerRecipients(token),
      listRecipientCertificates(token, recipientId),
    ])
    const recipient = recipients.find(item => item.id === recipientId)
    if (!recipient) throw new Error('Recipient not found.')
    return { recipient, certificates }
  }, [id])
  const { data, loading, error, reload } = useApiQuery(loadHistory, 'Recipient history could not be loaded.')
  const recipient: IssuerRecipient | null = data?.recipient ?? null
  const certificates: RecipientCertificate[] = data?.certificates ?? []
  const back = () => router.navigate('/(issuer)/students')

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  const openCertificate = async (certificateId: string) => {
    setSelectedId(certificateId)
    setSelected(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      setSelected(await getCertificate(await requireToken(), certificateId))
    } catch (loadError) {
      setDetailError(loadError instanceof Error ? loadError.message : 'Unable to load certificate details.')
    } finally {
      setDetailLoading(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <LinkButton label="← Back to Recipients" onPress={back} underline={false} />
        {loading && !data ? <ActivityIndicator color={H.brand} /> : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{error}</Banner>
            <Button small variant="outline" label="Retry loading history" onPress={() => void reload()} />
          </View>
        ) : null}
        {recipient ? (
          <>
            <PageHeader title={recipient.recipientName} description={recipient.institutionReference ? `Ref: ${recipient.institutionReference}` : 'Certificate history'} />
            <View style={is.softBox}>
              {recipient.email ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ flexShrink: 1, fontSize: 14, color: H.navy }}>{recipient.email}</Text>
                  {recipient.emailVerifiedAt
                    ? <Text style={{ fontSize: 12, fontWeight: '600', color: H.green }}>✓ Verified</Text>
                    : <Text style={is.rowMeta}>Unverified</Text>}
                </View>
              ) : null}
              {recipient.institutionReference ? <Text style={is.mono}>{recipient.institutionReference}</Text> : null}
              <Text style={is.rowMeta}>Added {formatDate(recipient.createdAt)}</Text>
            </View>
            {certificates.length === 0 ? <EmptyState>No certificates issued to this recipient yet.</EmptyState> : (
              <View style={is.listCard}>
                {certificates.map((certificate, index) => (
                  <View key={certificate.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={[is.rowTitle, { flex: 1 }]}>{certificate.title}</Text>
                      <Text style={is.rowMeta}>{certificate.status.replaceAll('_', ' ')}</Text>
                    </View>
                    <Text style={is.mono}>{certificate.certificateId}</Text>
                    <Text style={is.rowMeta}>{certificate.certificateType} · Issued {formatDate(certificate.issueDate)}</Text>
                    <Button small variant="outline" icon="eye-outline" label="View" style={{ alignSelf: 'flex-start', marginTop: 4 }}
                      onPress={() => void openCertificate(certificate.certificateId)} />
                  </View>
                ))}
              </View>
            )}
            {certificates.length > 0 ? <Text style={is.rowMeta}>{certificates.length} certificate{certificates.length !== 1 ? 's' : ''}</Text> : null}
          </>
        ) : null}
      </HolderScreen>

      <Dialog visible={!!selectedId} onClose={() => { setSelectedId(null); setSelected(null); setDetailError('') }} title="Certificate details" subtitle={selectedId ?? undefined}>
        {detailLoading ? <ActivityIndicator color={H.brand} /> : null}
        {detailError ? <Banner tone="error">{detailError}</Banner> : null}
        {selected ? <CertificateDetailFields cert={selected} /> : null}
      </Dialog>
    </View>
  )
}

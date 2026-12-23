import { useState } from 'react'
import { Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Button, EmptyState, HolderScreen, LinkButton } from '@/components/dashboard/ui'
import { CertStatusPill, PageHeader, issuerStyles as is } from '@/components/issuer/ui'
import { CertificateDetailFields } from '@/components/issuer/dialogs'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDate } from '@/data/issuerMockData'

/** Website StudentCertificateHistory (/students/:recipientId): recipient summary and their certificates. */
export default function StudentCertificateHistory() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const { recipients, certificates } = useIssuerStore()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const recipient = recipients.find(r => String(r.id) === id)
  const certs = certificates.filter(c => recipient && c.recipientId === recipient.id)
  const selected = certificates.find(c => c.certificateId === selectedId)
  const back = () => router.navigate('/(issuer)/students')

  if (!recipient) {
    return (
      <HolderScreen>
        <LinkButton label="← Back to Recipients" onPress={back} underline={false} />
        <EmptyState>Invalid recipient.</EmptyState>
      </HolderScreen>
    )
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <LinkButton label="← Back to Recipients" onPress={back} underline={false} />
        <PageHeader title={recipient.recipientName} description={recipient.institutionReference ? `Ref: ${recipient.institutionReference}` : 'Certificate history'} />

        <View style={is.softBox}>
          {recipient.email ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Ionicons name="mail-outline" size={14} color={H.brand} />
              <Text style={{ flexShrink: 1, fontSize: 14, color: H.navy }}>{recipient.email}</Text>
              {recipient.emailVerifiedAt
                ? <Text style={{ fontSize: 12, fontWeight: '600', color: H.green }}>✓ Verified</Text>
                : <Text style={is.rowMeta}>Unverified</Text>}
            </View>
          ) : null}
          {recipient.institutionReference ? <Text style={is.mono}>{recipient.institutionReference}</Text> : null}
          <Text style={is.rowMeta}>Added {formatDate(recipient.createdAt)}</Text>
        </View>

        {certs.length === 0 ? <EmptyState>No certificates issued to this recipient yet.</EmptyState> : (
          <View style={is.listCard}>
            {certs.map((c, index) => (
              <View key={c.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowTitle, { flex: 1 }]}>{c.title}</Text>
                  <CertStatusPill status={c.status} />
                </View>
                <Text style={is.mono}>{c.certificateId}</Text>
                <Text style={is.rowMeta}>{c.certificateType} · Issued {formatDate(c.issueDate)}</Text>
                <Button small variant="outline" icon="eye-outline" label="View" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => setSelectedId(c.certificateId)} />
              </View>
            ))}
          </View>
        )}
        {certs.length > 0 ? <Text style={is.rowMeta}>{certs.length} certificate{certs.length !== 1 ? 's' : ''}</Text> : null}
      </HolderScreen>

      <Dialog visible={!!selected} onClose={() => setSelectedId(null)} title="Certificate details" subtitle={selectedId ?? undefined}>
        {selected ? <CertificateDetailFields cert={selected} /> : null}
      </Dialog>
    </View>
  )
}

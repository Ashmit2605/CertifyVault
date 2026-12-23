import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { useHolderStore } from '@/components/holder/HolderStore'
import { Dialog } from '@/components/dashboard/overlays'
import { Button, Chip, EmptyState, HolderScreen, PageTitle, StatusPill, useToast } from '@/components/dashboard/ui'
import { formatDate, getMockCredentialDetail, type HolderCredentialDetail } from '@/data/holderMockData'

const FILTERS = ['All', 'Degree', 'Course', 'Internship', 'Training', 'Other']
const KNOWN_TYPES = ['degree', 'course', 'internship', 'training']

const isRevoked = (status: string) => status.toLowerCase().includes('revok')

export default function MyCertificates() {
  const router = useRouter()
  const { credentials } = useHolderStore()
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<HolderCredentialDetail | null>(null)
  const [toast, showToast] = useToast()

  const filtered = useMemo(() => credentials.filter(credential => {
    const type = credential.certificateType.toLowerCase()
    const matchesFilter = filter === 'All' || type === filter.toLowerCase() || (filter === 'Other' && !KNOWN_TYPES.includes(type))
    const needle = query.trim().toLowerCase()
    return matchesFilter && (!needle
      || credential.title.toLowerCase().includes(needle)
      || (credential.institutionName ?? '').toLowerCase().includes(needle)
      || credential.certificateId.toLowerCase().includes(needle))
  }), [credentials, filter, query])

  const openDetails = (certificateId: string) => {
    const detail = getMockCredentialDetail(certificateId)
    if (detail) { setSelected(detail); return }
    const credential = credentials.find(item => item.certificateId === certificateId)
    if (!credential) return
    setSelected({
      claimId: credential.claimId,
      certificate: { certificateId, studentName: '', course: credential.course, certificateType: credential.certificateType, title: credential.title, grade: null, issueDate: credential.issueDate, expiryDate: null, status: credential.status, revocationStatus: 'active', blockchainTxHash: null },
      institutionName: credential.institutionName,
      sharing: null,
    })
  }

  const downloadPdf = (certificateId: string) => {
    // Frontend-only phase: the PDF is served by the backend after integration.
    showToast(`${certificateId}.pdf will download once the wallet is connected to the server.`)
  }

  const share = (certificateId: string) => router.navigate({ pathname: '/(holder)/share', params: { certificate: certificateId } })

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageTitle
          title="My Certificates"
          subtitle={`Your credential wallet — ${credentials.length} ${credentials.length === 1 ? 'credential' : 'credentials'}`}
        />

        <View style={s.search}>
          <Ionicons name="search-outline" size={16} color={H.muted2} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search certificates..."
            placeholderTextColor={H.muted3}
            accessibilityLabel="Search certificates"
            style={s.searchInput}
            returnKeyType="search"
          />
          {query ? <Ionicons name="close-circle" size={17} color={H.muted3} onPress={() => setQuery('')} accessibilityLabel="Clear search" /> : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters} style={{ marginHorizontal: -16 }}>
          {FILTERS.map(item => <Chip key={item} label={item} active={filter === item} onPress={() => setFilter(item)} />)}
        </ScrollView>

        {filtered.length === 0 ? (
          <EmptyState>{credentials.length ? 'No certificates match your search.' : 'No credentials have been claimed into this wallet yet.'}</EmptyState>
        ) : (
          <View style={{ gap: 16 }}>
            {filtered.map(credential => {
              const revoked = isRevoked(credential.status)
              return (
                <View key={credential.claimId} style={s.card}>
                  <View style={s.cardTop}>
                    <View style={s.certIcon}><Text style={{ fontSize: 22 }}>{credential.icon}</Text></View>
                    {revoked
                      ? <StatusPill label="Revoked" tone="red" icon="shield-outline" />
                      : <StatusPill label={credential.status.charAt(0).toUpperCase() + credential.status.slice(1)} tone="green" icon="shield-checkmark-outline" />}
                  </View>
                  <Text style={s.title}>{credential.title}</Text>
                  <Text style={s.issuer}>{credential.institutionName ?? 'Issuing institution'}</Text>
                  <Text style={s.date}>Issued: {formatDate(credential.issueDate)}</Text>
                  <Text style={s.id}>{credential.certificateId}</Text>
                  <View style={s.actions}>
                    <Button label="View" icon="eye-outline" variant="outline" style={{ flex: 1 }} onPress={() => openDetails(credential.certificateId)} />
                    <Button label="Share" icon="share-social-outline" style={{ flex: 1 }} onPress={() => share(credential.certificateId)} />
                  </View>
                  <Button label="Download PDF" icon="download-outline" variant="ghost" disabled={revoked} style={{ marginTop: 6, minHeight: 38 }} onPress={() => downloadPdf(credential.certificateId)} />
                </View>
              )
            })}
          </View>
        )}
      </HolderScreen>

      <Dialog visible={!!selected} onClose={() => setSelected(null)} title="Credential details" subtitle={selected?.certificate.title}>
        {selected ? (
          <>
            <Detail label="Credential ID" value={selected.certificate.certificateId} />
            <Detail label="Institution" value={selected.institutionName ?? 'Not provided'} />
            <Detail label="Course" value={selected.certificate.course} />
            <Detail label="Issued" value={formatDate(selected.certificate.issueDate)} />
            <Detail label="Status" value={`${selected.certificate.status} / ${selected.certificate.revocationStatus}`} capitalize />
            <Detail label="Blockchain" value={selected.certificate.blockchainTxHash ?? 'Not registered'} />
            <Button
              label="Download original PDF"
              icon="download-outline"
              disabled={isRevoked(selected.certificate.status)}
              style={{ marginTop: 6, minHeight: 48 }}
              onPress={() => downloadPdf(selected.certificate.certificateId)}
            />
          </>
        ) : null}
      </Dialog>
      {toast}
    </View>
  )
}

function Detail({ label, value, capitalize }: { label: string; value: string; capitalize?: boolean }) {
  return (
    <View>
      <Text style={s.dt}>{label}</Text>
      <Text style={[s.dd, capitalize && { textTransform: 'capitalize' }]} selectable>{value}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF' },
  searchInput: { flex: 1, fontSize: 14, color: H.navy, paddingVertical: 0 },
  filters: { gap: 8, paddingHorizontal: 16 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, padding: 20, ...cardShadow },
  cardTop: { flexDirection: 'row', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
  certIcon: { width: 48, height: 48, borderRadius: 12, backgroundColor: H.blueBg, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15.5, fontWeight: '600', color: H.navy, lineHeight: 21 },
  issuer: { marginTop: 2, fontSize: 13.5, color: H.muted },
  date: { marginTop: 8, fontSize: 12, color: H.muted3 },
  id: { fontSize: 11.5, color: H.muted4 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: H.divider },
  dt: { fontSize: 13, color: H.muted2 },
  dd: { marginTop: 2, fontSize: 14, fontWeight: '500', color: H.navy },
})

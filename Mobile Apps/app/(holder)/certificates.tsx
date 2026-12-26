import { useMemo, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import {
  ActivityIndicator,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import * as Sharing from 'expo-sharing'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { Pressable } from '@/components/ui/pressable'
import PdfPreview from '@/components/holder/PdfPreview'
import type { PdfPreviewHandle } from '@/components/holder/PdfPreview.types'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, Chip, EmptyState, HolderScreen, PageTitle, StatusPill, useToast } from '@/components/dashboard/ui'
import {
  downloadHolderCertificatePdf,
  getHolderCredentialDetail,
  getHolderCredentials,
  type WalletCredential,
  type WalletCredentialDetail,
} from '@/lib/api/dashboard'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

const FILTERS = ['All', 'Degree', 'Course', 'Internship', 'Training', 'Other']
const KNOWN_TYPES = ['degree', 'course', 'internship', 'training']

const isRevoked = (status: string) => status.toLowerCase().includes('revok')
const isExpired = (status: string) => status.toLowerCase().includes('expir')

export function formatDate(value: string | null) {
  if (!value) return 'Not provided'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function MyCertificates() {
  const router = useRouter()
  const requireToken = useApiToken()
  const { data, loading, error, reload } = useApiQuery(getHolderCredentials, 'Unable to load your certificates.')
  const credentials = useMemo(() => data ?? [], [data])
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<WalletCredentialDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [preview, setPreview] = useState<{ visible: boolean; uri: string; title: string; certificateId: string }>({
    visible: false,
    uri: '',
    title: '',
    certificateId: '',
  })
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [pageCount, setPageCount] = useState(0)
  const [pageNumber, setPageNumber] = useState(1)
  const [scale, setScale] = useState(1)
  const pdfRef = useRef<PdfPreviewHandle>(null)
  const [downloading, setDownloading] = useState(false)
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

  const openDetails = async (certificate: WalletCredential) => {
    setSelected(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      setSelected(await getHolderCredentialDetail(await requireToken(), certificate.certificateId))
    } catch (loadError) {
      setDetailError(loadError instanceof Error ? loadError.message : 'The certificate details could not be loaded.')
    } finally {
      setDetailLoading(false)
    }
  }

  const openPreview = async (certificate: WalletCredential) => {
    setSelected(null)
    setDetailError('')
    setPreview({ visible: true, uri: '', title: certificate.title, certificateId: certificate.certificateId })
    setPreviewLoading(Platform.OS !== 'web')
    setPreviewError('')
    setPageCount(0)
    setPageNumber(1)
    setScale(1)
    if (Platform.OS === 'web') return

    try {
      const uri = await downloadHolderCertificatePdf(await requireToken(), certificate.certificateId, 'cache')
      setPreview(current => ({ ...current, uri }))
    } catch (loadError) {
      setPreviewError(loadError instanceof Error ? loadError.message : 'The original certificate PDF could not be loaded.')
    } finally {
      setPreviewLoading(false)
    }
  }

  const downloadAndSharePdf = async (certificateId: string) => {
    if (Platform.OS === 'web') {
      showToast('PDF downloads are available in the CertifyVault mobile app.')
      return
    }

    setDownloading(true)
    try {
      const uri = await downloadHolderCertificatePdf(await requireToken(), certificateId, 'documents')
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `${certificateId}.pdf` })
        showToast('PDF saved and ready to open or share.')
      } else {
        showToast(`PDF saved to app documents: ${certificateId}.pdf`)
      }
    } catch (downloadError) {
      showToast(downloadError instanceof Error ? downloadError.message : 'The PDF could not be downloaded.')
    } finally {
      setDownloading(false)
    }
  }

  const share = (certificateId: string) => router.navigate({ pathname: '/(holder)/share', params: { certificate: certificateId } })
  const goToPage = (page: number) => {
    const next = Math.min(Math.max(1, page), pageCount || 1)
    setPageNumber(next)
    pdfRef.current?.setPage(next)
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={loading && data !== null} onRefresh={() => void reload()} tintColor={H.brand} />}>
        <PageTitle
          title="My Certificates"
          subtitle={`Your credential wallet — ${credentials.length} ${credentials.length === 1 ? 'credential' : 'credentials'}`}
        />

        {error ? (
          <Banner tone="error" action={<Button label="Retry" small variant="outline" onPress={() => void reload()} />}>
            {error}
          </Banner>
        ) : null}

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

        {loading && data === null ? (
          <View style={s.loadingState}><ActivityIndicator color={H.brand} /><Text style={s.loadingText}>Loading your certificates…</Text></View>
        ) : filtered.length === 0 ? (
          <EmptyState>{credentials.length ? 'No certificates match your search.' : 'No credentials have been claimed into this wallet yet.'}</EmptyState>
        ) : (
          <View style={{ gap: 16 }}>
            {filtered.map(credential => {
              const revoked = isRevoked(credential.status)
              return (
                <View key={credential.claimId} style={s.card}>
                  <View style={s.cardTop}>
                    <View style={s.certIcon}><Text style={{ fontSize: 22 }}>🎓</Text></View>
                    {revoked
                      ? <StatusPill label="Revoked" tone="red" icon="shield-outline" />
                      : isExpired(credential.status)
                        ? <StatusPill label="Expired" tone="gray" icon="time-outline" />
                        : <StatusPill label={credential.status.charAt(0).toUpperCase() + credential.status.slice(1)} tone="green" icon="shield-checkmark-outline" />}
                  </View>
                  <Text style={s.title}>{credential.title}</Text>
                  <Text style={s.issuer}>{credential.institutionName ?? 'Issuing institution'}</Text>
                  <Text style={s.date}>Issued: {formatDate(credential.issueDate)}</Text>
                  <Text style={s.id}>{credential.certificateId}</Text>
                  <View style={s.actions}>
                    <Button label="View" icon="eye-outline" variant="outline" style={{ flex: 1 }} onPress={() => void openDetails(credential)} />
                    <Button label="Share" icon="share-social-outline" style={{ flex: 1 }} onPress={() => share(credential.certificateId)} />
                  </View>
                  <View style={s.secondaryActions}>
                    <Button label="Preview" icon="document-text-outline" variant="ghost" disabled={!['issued', 'revoked', 'expired'].includes(credential.status.toLowerCase())} style={{ flex: 1, minHeight: 38 }} onPress={() => void openPreview(credential)} />
                    <Button label="Download PDF" icon="download-outline" variant="ghost" disabled={downloading || (!['issued', 'revoked', 'expired'].includes(credential.status.toLowerCase()))} style={{ flex: 1, minHeight: 38 }} onPress={() => void downloadAndSharePdf(credential.certificateId)} />
                  </View>
                </View>
              )
            })}
          </View>
        )}
      </HolderScreen>

      <Dialog visible={detailLoading || !!selected || !!detailError} onClose={() => { setSelected(null); setDetailError('') }} title="Credential details" subtitle={selected?.certificate.title}>
        {detailLoading ? (
          <View style={s.loadingState}><ActivityIndicator color={H.brand} /><Text style={s.loadingText}>Loading certificate details…</Text></View>
        ) : detailError ? (
          <Banner tone="error">{detailError}</Banner>
        ) : selected ? (
          <>
            <Detail label="Credential ID" value={selected.certificate.certificateId} />
            <Detail label="Institution" value={selected.institutionName ?? 'Not provided'} />
            <Detail label="Course" value={selected.certificate.course} />
            <Detail label="Student" value={selected.certificate.studentName} />
            <Detail label="Certificate number" value={selected.certificate.certificateNumber ?? 'Not provided'} />
            <Detail label="Certificate type" value={selected.certificate.certificateType} />
            <Detail label="Grade" value={selected.certificate.grade ?? 'Not provided'} />
            <Detail label="Issued" value={formatDate(selected.certificate.issueDate)} />
            <Detail label="Expires" value={formatDate(selected.certificate.expiryDate)} />
            <Detail label="Status" value={`${selected.certificate.status} / ${selected.certificate.revocationStatus}`} capitalize />
            {selected.certificate.revocationReason ? <Detail label="Revocation reason" value={selected.certificate.revocationReason} /> : null}
            <Detail label="Blockchain network" value={selected.certificate.blockchainNetwork ?? 'Not registered'} />
            <Detail label="Blockchain transaction" value={selected.certificate.blockchainTxHash ?? 'Not registered'} />
            <Detail label="Block number" value={selected.certificate.blockchainBlockNumber ?? 'Not available'} />
            <Detail label="Registration" value={selected.certificate.registrationStatus} capitalize />
            <Detail label="Certificate hash" value={selected.certificate.certificateHash || 'Not available'} />
            <Button
              label="Preview original PDF"
              icon="document-text-outline"
              disabled={!['issued', 'revoked', 'expired'].includes(selected.certificate.status.toLowerCase())}
              style={{ marginTop: 6, minHeight: 48 }}
              onPress={() => void openPreview({
                claimId: selected.claimId,
                certificateId: selected.certificate.certificateId,
                certificateNumber: selected.certificate.certificateNumber,
                title: selected.certificate.title,
                course: selected.certificate.course,
                certificateType: selected.certificate.certificateType,
                issueDate: selected.certificate.issueDate,
                status: selected.certificate.status,
                institutionName: selected.institutionName,
              })}
            />
          </>
        ) : null}
      </Dialog>

      <Modal visible={preview.visible} animationType="fade" onRequestClose={() => setPreview(current => ({ ...current, visible: false }))} statusBarTranslucent navigationBarTranslucent>
        <View style={s.preview}>
          <View style={[s.previewHeader, { paddingTop: Platform.OS === 'android' ? 18 : 48 }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={s.previewTitle}>{preview.title}</Text>
              <Text numberOfLines={1} style={s.previewSubtitle}>{preview.certificateId}.pdf</Text>
            </View>
            {Platform.OS !== 'web' && pageCount > 1 ? (
              <View style={s.pageControls}>
                <PressIcon label="Previous page" disabled={pageNumber <= 1} onPress={() => goToPage(pageNumber - 1)} icon="chevron-back" />
                <Text style={s.pageText}>{pageNumber}/{pageCount}</Text>
                <PressIcon label="Next page" disabled={pageNumber >= pageCount} onPress={() => goToPage(pageNumber + 1)} icon="chevron-forward" />
              </View>
            ) : null}
          </View>

          <View style={s.previewBody}>
            {Platform.OS === 'web' ? (
              <PdfPreview
                ref={pdfRef}
                uri={preview.uri}
                scale={scale}
                onLoadComplete={setPageCount}
                onPageChanged={setPageNumber}
                onError={setPreviewError}
              />
            ) : previewLoading ? (
              <View style={s.previewState}><ActivityIndicator color="#FFFFFF" /><Text style={s.previewStateText}>Loading original certificate…</Text></View>
            ) : previewError ? (
              <View style={s.previewState}><Text style={s.previewError}>{previewError}</Text></View>
            ) : preview.uri ? (
              <PdfPreview
                ref={pdfRef}
                uri={preview.uri}
                scale={scale}
                onLoadComplete={pages => { setPageCount(pages); setPageNumber(1) }}
                onPageChanged={setPageNumber}
                onError={message => setPreviewError(message || 'This certificate PDF could not be rendered.')}
              />
            ) : null}
          </View>

          <View style={s.previewFooter}>
            {Platform.OS !== 'web' ? (
              <>
                <PressIcon label="Zoom out" disabled={scale <= 0.5} onPress={() => setScale(current => Math.max(0.5, current - 0.25))} icon="remove" />
                <PressIcon label="Reset zoom" onPress={() => setScale(1)} icon="scan" />
                <PressIcon label="Zoom in" disabled={scale >= 3} onPress={() => setScale(current => Math.min(3, current + 0.25))} icon="add" />
              </>
            ) : null}
            <PressIcon label="Download and share PDF" disabled={downloading} onPress={() => void downloadAndSharePdf(preview.certificateId)} icon="download-outline" />
            <PressIcon label="Close preview" onPress={() => setPreview(current => ({ ...current, visible: false }))} icon="close" />
          </View>
        </View>
      </Modal>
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

function PressIcon({
  label,
  icon,
  onPress,
  disabled,
}: {
  label: string
  icon: ComponentProps<typeof Ionicons>['name']
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.previewIconButton, pressed && { backgroundColor: 'rgba(255,255,255,0.16)' }, disabled && { opacity: 0.35 }]}
    >
      <Ionicons name={icon} size={20} color="#FFFFFF" />
    </Pressable>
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
  secondaryActions: { flexDirection: 'row', gap: 4, marginTop: 4 },
  loadingState: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: H.muted },
  preview: { flex: 1, backgroundColor: '#202124' },
  previewHeader: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 10, backgroundColor: '#292A2D', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.10)' },
  previewTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  previewSubtitle: { marginTop: 2, color: 'rgba(255,255,255,0.55)', fontSize: 11 },
  pageControls: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  pageText: { minWidth: 54, textAlign: 'center', color: 'rgba(255,255,255,0.78)', fontSize: 12 },
  previewBody: { flex: 1, backgroundColor: '#3C3D40' },
  previewState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
  previewStateText: { color: 'rgba(255,255,255,0.75)', fontSize: 14 },
  previewError: { maxWidth: 420, textAlign: 'center', color: '#FECACA', fontSize: 14, lineHeight: 20 },
  pdf: { flex: 1, width: '100%', backgroundColor: '#3C3D40' },
  previewFooter: { minHeight: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8, backgroundColor: '#292A2D', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  previewIconButton: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})

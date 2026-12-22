import { useMemo, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Banner, Button, Chip, EmptyState, HolderScreen, useToast } from '@/components/dashboard/ui'
import { CertStatusPill, PageHeader, Pagination, SearchBar, issuerStyles as is, paginate } from '@/components/issuer/ui'
import { RevokeReasonDialog } from '@/components/issuer/dialogs'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import { formatDate, type CertificateStatus } from '@/data/issuerMockData'

const PAGE_SIZE = 10

const FILTERS: { value: CertificateStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'issued', label: 'Issued' },
  { value: 'pending_registration', label: 'Pending' },
  { value: 'registration_failed', label: 'Registration failed' },
  { value: 'revocation_pending', label: 'Revocation pending' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'expired', label: 'Expired' },
]

/** Website Certificates: search, status filters, retry-all banner, list with row actions and revoke modal. */
export default function IssuerCertificates() {
  const router = useRouter()
  const { certificates, retryRegistration, retryAllFailed, retryRevocation, revokeCertificate } = useIssuerStore()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<CertificateStatus | 'all'>('all')
  const [page, setPage] = useState(1)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [revokeId, setRevokeId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [toast, showToast] = useToast()

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return certificates.filter(cert =>
      (filter === 'all' || cert.status === filter) &&
      (!q || [cert.certificateId, cert.studentName, cert.course, cert.title].some(v => v.toLowerCase().includes(q))))
  }, [certificates, filter, search])
  const failedCount = certificates.filter(c => c.status === 'registration_failed').length

  const run = (certificateId: string, action: () => void, message: string) => {
    setBusyId(certificateId)
    setTimeout(() => {
      action()
      setBusyId(null)
      setNotice(message)
    }, 900)
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageHeader
          title="Certificates"
          description="Certificates issued by your institution"
          action={{ label: 'Issue Certificate', icon: 'add', onPress: () => router.navigate('/(issuer)/issue') }}
        />

        <SearchBar value={search} onChangeText={value => { setSearch(value); setPage(1) }} placeholder="Search certificate ID, student, or course…" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {FILTERS.map(f => <Chip key={f.value} label={f.label} active={filter === f.value} onPress={() => { setFilter(f.value); setPage(1) }} />)}
        </ScrollView>

        {failedCount > 0 ? (
          <Banner
            tone="warning"
            action={<Button small label={`Retry all failed (${failedCount})`} icon="refresh" variant="outline" style={{ alignSelf: 'flex-start' }} onPress={() => {
              const count = retryAllFailed()
              setNotice(`Retried blockchain registration for ${count} certificate${count === 1 ? '' : 's'}.`)
            }} />}
          >
            {failedCount} certificate{failedCount === 1 ? '' : 's'} failed blockchain registration. The private PDF is not available until registration is confirmed.
          </Banner>
        ) : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}

        {rows.length === 0 ? (
          <EmptyState>{search || filter !== 'all' ? 'No certificates match your filters.' : 'No certificates issued yet.'}</EmptyState>
        ) : (
          <View style={is.listCard}>
            {paginate(rows, page, PAGE_SIZE).map((cert, index) => {
              const busy = busyId === cert.certificateId
              return (
                <View key={cert.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={is.rowTitle}>{cert.studentName}</Text>
                      <Text style={is.rowSub}>{cert.title} · {cert.course}</Text>
                    </View>
                    <CertStatusPill status={cert.status} />
                  </View>
                  <Text style={is.mono} selectable>{cert.certificateId}</Text>
                  {cert.blockchainTxHash ? <Text style={is.rowMeta} numberOfLines={1}>Tx {cert.blockchainTxHash.slice(0, 18)}…</Text> : null}
                  <Text style={is.rowMeta}>Issued {formatDate(cert.issueDate)} · Chain: {cert.registrationStatus.replaceAll('_', ' ')}</Text>
                  <View style={is.actions}>
                    <Button small variant="outline" label="View" icon="eye-outline" onPress={() => router.push({ pathname: '/(issuer)/certificate-details', params: { id: cert.certificateId } })} />
                    {cert.status === 'issued' || cert.status === 'revoked' ? (
                      <Button small variant="outline" label="Download" icon="download-outline" onPress={() => showToast(`${cert.certificateId}.pdf downloaded (demo)`)} />
                    ) : null}
                    {cert.status === 'registration_failed' || cert.status === 'pending_registration' ? (
                      <Button small variant="outline" label={busy ? 'Retrying…' : 'Retry registration'} icon="refresh" loading={busy} disabled={!!busyId}
                        onPress={() => run(cert.certificateId, () => retryRegistration(cert.certificateId), `${cert.certificateId} registration confirmed on the blockchain.`)} />
                    ) : null}
                    {cert.status === 'revocation_pending' ? (
                      <Button small variant="outline" label={busy ? 'Checking…' : 'Retry revocation'} icon="refresh" loading={busy} disabled={!!busyId}
                        onPress={() => run(cert.certificateId, () => retryRevocation(cert.certificateId), `${cert.certificateId} revocation confirmed on the blockchain.`)} />
                    ) : null}
                    {cert.status === 'issued' ? (
                      <Button small variant="dangerOutline" label="Revoke" icon="ban-outline" onPress={() => setRevokeId(cert.certificateId)} />
                    ) : null}
                  </View>
                </View>
              )
            })}
          </View>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} noun="certificates" onChange={setPage} />
      </HolderScreen>

      <RevokeReasonDialog
        certificateId={revokeId}
        onClose={() => setRevokeId(null)}
        onConfirm={reason => {
          if (revokeId) revokeCertificate(revokeId, reason)
          setNotice(`Revocation submitted for ${revokeId}. It is marked revoked once the blockchain confirms.`)
          setRevokeId(null)
        }}
      />
      {toast}
    </View>
  )
}

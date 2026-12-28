import { useCallback, useState } from 'react'
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Banner, Button, Chip, EmptyState, HolderScreen, useToast } from '@/components/dashboard/ui'
import { CertStatusPill, PageHeader, Pagination, SearchBar, issuerStyles as is } from '@/components/issuer/ui'
import { RevokeReasonDialog } from '@/components/issuer/dialogs'
import { useApiToken } from '@/lib/api/useApiQuery'
import {
  downloadAndShareCertificatePdf,
  listAllCertificatesByStatus,
  listCertificates,
  retryRegistration,
  retryRevocation,
  revokeCertificate,
  type CertificateRecord,
  type CertificateStatus,
} from '@/lib/api/certificates'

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

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export default function IssuerCertificates() {
  const router = useRouter()
  const requireToken = useApiToken()
  const [certificates, setCertificates] = useState<CertificateRecord[]>([])
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<CertificateStatus | 'all'>('all')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [revokeId, setRevokeId] = useState<string | null>(null)
  const [bulkRetryBusy, setBulkRetryBusy] = useState(false)
  const [bulkRetryProgress, setBulkRetryProgress] = useState<{ completed: number; total: number } | null>(null)
  const [bulkRetrySummary, setBulkRetrySummary] = useState<{
    accepted: number
    failures: { certificateId: string; message: string }[]
  } | null>(null)
  const [toast, showToast] = useToast()

  const loadCertificates = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const result = await listCertificates(await requireToken(), {
        search,
        status: filter,
        page,
        pageSize: PAGE_SIZE,
      })
      setCertificates(result.certificates)
      setTotal(result.pagination.total)
    } catch (loadError) {
      setError(errorText(loadError, 'Unable to load certificates.'))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [filter, page, requireToken, search])

  useFocusEffect(useCallback(() => {
    void loadCertificates()
  }, [loadCertificates]))

  const refresh = () => {
    setRefreshing(true)
    void loadCertificates(true)
  }

  const runCertificateAction = async (
    certificateId: string,
    action: (token: string) => Promise<CertificateRecord>,
    successMessage: string,
  ) => {
    setBusyId(certificateId)
    setError('')
    setNotice('')
    try {
      await action(await requireToken())
      setNotice(successMessage)
      await loadCertificates(true)
    } catch (actionError) {
      setError(errorText(actionError, 'The certificate action could not be completed.'))
    } finally {
      setBusyId(null)
    }
  }

  const handleDownload = async (certificate: CertificateRecord) => {
    setBusyId(certificate.certificateId)
    setError('')
    setNotice('')
    try {
      await downloadAndShareCertificatePdf(await requireToken(), certificate.certificateId)
      showToast(`${certificate.certificateId}.pdf saved and ready to share.`)
    } catch (downloadError) {
      setError(errorText(downloadError, 'Certificate download failed.'))
    } finally {
      setBusyId(null)
    }
  }

  const retryAllFailed = async () => {
    setBulkRetryBusy(true)
    setBulkRetrySummary(null)
    setBulkRetryProgress(null)
    setError('')
    setNotice('')
    try {
      const token = await requireToken()
      const failedCertificates = await listAllCertificatesByStatus(token, 'registration_failed', search)
      const failures: { certificateId: string; message: string }[] = []
      let accepted = 0
      setBulkRetryProgress({ completed: 0, total: failedCertificates.length })

      for (let index = 0; index < failedCertificates.length; index += 1) {
        const certificate = failedCertificates[index]
        try {
          const retried = await retryRegistration(token, certificate.certificateId)
          if (retried.status === 'registration_failed') {
            failures.push({
              certificateId: certificate.certificateId,
              message: 'Registration is still failing after the retry.',
            })
          } else {
            accepted += 1
          }
        } catch (retryError) {
          failures.push({
            certificateId: certificate.certificateId,
            message: errorText(retryError, 'Registration retry failed.'),
          })
        }
        setBulkRetryProgress({ completed: index + 1, total: failedCertificates.length })
      }

      setBulkRetrySummary({ accepted, failures })
      setPage(1)
      const refreshed = await listCertificates(await requireToken(), {
        search,
        status: filter,
        page: 1,
        pageSize: PAGE_SIZE,
      })
      setCertificates(refreshed.certificates)
      setTotal(refreshed.pagination.total)
    } catch (retryError) {
      setError(errorText(retryError, 'Failed registrations could not be retried.'))
    } finally {
      setBulkRetryBusy(false)
      setBulkRetryProgress(null)
    }
  }

  const confirmRevocation = async (reason: string) => {
    if (!revokeId) return
    const certificateId = revokeId
    setBusyId(certificateId)
    setError('')
    try {
      await revokeCertificate(await requireToken(), certificateId, reason)
      setRevokeId(null)
      setNotice(`Revocation submitted for ${certificateId}.`)
      await loadCertificates(true)
    } catch (revokeError) {
      setError(errorText(revokeError, 'Certificate revocation failed.'))
      throw revokeError
    } finally {
      setBusyId(null)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <PageHeader
          title="Certificates"
          description="Certificates issued by your institution"
          action={{ label: 'Issue Certificate', icon: 'add', onPress: () => router.navigate('/(issuer)/issue') }}
        />

        <SearchBar
          value={search}
          onChangeText={value => { setSearch(value); setPage(1); setBulkRetrySummary(null) }}
          placeholder="Search certificate ID, student, or course…"
          right={busyId || bulkRetryBusy ? <Text style={is.rowMeta}>Working…</Text> : undefined}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {FILTERS.map(item => (
            <Chip
              key={item.value}
              label={item.label}
              active={filter === item.value}
              onPress={() => { setFilter(item.value); setPage(1); setBulkRetrySummary(null) }}
            />
          ))}
        </ScrollView>

        {error ? <Banner tone="error" action={<Button small label="Try again" variant="outline" onPress={() => void loadCertificates()} />}>{error}</Banner> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {filter === 'registration_failed' && total > 0 ? (
          <Banner
            tone="warning"
            action={(
              <Button
                small
                label={bulkRetryProgress ? `Retrying ${bulkRetryProgress.completed}/${bulkRetryProgress.total}…` : `Retry all failed (${total})`}
                icon="refresh"
                variant="outline"
                loading={bulkRetryBusy}
                disabled={bulkRetryBusy || !!busyId}
                onPress={() => void retryAllFailed()}
              />
            )}
          >
            {total} certificate{total === 1 ? '' : 's'} failed blockchain registration.
          </Banner>
        ) : null}
        {bulkRetrySummary ? (
          <Banner tone={bulkRetrySummary.failures.length ? 'warning' : 'success'}>
            {bulkRetrySummary.accepted} retry request{bulkRetrySummary.accepted === 1 ? '' : 's'} accepted.
            {bulkRetrySummary.failures.length ? ` ${bulkRetrySummary.failures.length} could not be retried.` : ''}
            {bulkRetrySummary.failures.slice(0, 5).map(failure => (
              <Text key={failure.certificateId}>{'\n'}{failure.certificateId}: {failure.message}</Text>
            ))}
          </Banner>
        ) : null}

        {loading ? (
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, padding: 28 }}>
            <ActivityIndicator />
            <Text style={is.rowMeta}>Loading certificates…</Text>
          </View>
        ) : certificates.length === 0 ? (
          <EmptyState>{search || filter !== 'all' ? 'No certificates match your filters.' : 'No certificates issued yet.'}</EmptyState>
        ) : (
          <View style={is.listCard}>
            {certificates.map((certificate, index) => {
              const busy = busyId === certificate.certificateId
              return (
                <View key={certificate.id} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={is.rowTitle}>{certificate.studentName}</Text>
                      <Text style={is.rowSub}>{certificate.title} · {certificate.course}</Text>
                    </View>
                    <CertStatusPill status={certificate.status} />
                  </View>
                  <Text style={is.mono} selectable>{certificate.certificateId}</Text>
                  {certificate.blockchainTxHash ? <Text style={is.rowMeta} numberOfLines={1}>Tx {certificate.blockchainTxHash.slice(0, 18)}…</Text> : null}
                  <Text style={is.rowMeta}>Issued {formatDate(certificate.issueDate)} · Chain: {certificate.registrationStatus.replaceAll('_', ' ')}</Text>
                  <View style={is.actions}>
                    <Button small variant="outline" label="View" icon="eye-outline" onPress={() => router.push({ pathname: '/(issuer)/certificate-details', params: { id: certificate.certificateId } })} />
                    {certificate.status === 'issued' || certificate.status === 'revoked' ? (
                      <Button small variant="outline" label={busy ? 'Downloading…' : 'Download'} icon="download-outline" loading={busy} disabled={!!busyId || bulkRetryBusy} onPress={() => void handleDownload(certificate)} />
                    ) : null}
                    {certificate.status === 'registration_failed' || certificate.status === 'pending_registration' ? (
                      <Button
                        small variant="outline" label={busy ? 'Retrying…' : 'Retry registration'} icon="refresh" loading={busy}
                        disabled={!!busyId || bulkRetryBusy}
                        onPress={() => void runCertificateAction(certificate.certificateId, token => retryRegistration(token, certificate.certificateId), `${certificate.certificateId} registration retry submitted.`)}
                      />
                    ) : null}
                    {certificate.status === 'revocation_pending' ? (
                      <Button
                        small variant="outline" label={busy ? 'Checking…' : 'Retry revocation'} icon="refresh" loading={busy}
                        disabled={!!busyId || bulkRetryBusy}
                        onPress={() => void runCertificateAction(certificate.certificateId, token => retryRevocation(token, certificate.certificateId), `${certificate.certificateId} revocation status refreshed.`)}
                      />
                    ) : null}
                    {certificate.status === 'issued' ? (
                      <Button small variant="dangerOutline" label="Revoke" icon="ban-outline" disabled={!!busyId || bulkRetryBusy} onPress={() => setRevokeId(certificate.certificateId)} />
                    ) : null}
                  </View>
                </View>
              )
            })}
          </View>
        )}
        {!loading && !error ? <Pagination page={page} pageSize={PAGE_SIZE} total={total} noun="certificates" onChange={setPage} /> : null}
      </HolderScreen>

      <RevokeReasonDialog
        certificateId={revokeId}
        onClose={() => setRevokeId(null)}
        onConfirm={confirmRevocation}
      />
      {toast}
    </View>
  )
}

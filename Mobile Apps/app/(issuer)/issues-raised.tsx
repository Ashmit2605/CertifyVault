import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import * as Sharing from 'expo-sharing'
import { H } from '@/constants/dashboardTheme'
import { Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, EmptyState, HolderScreen, StatusPill, TextField } from '@/components/dashboard/ui'
import PdfPreview from '@/components/holder/PdfPreview'
import { Pagination, SearchBar, SummaryTile, TileGrid, issuerStyles as is } from '@/components/issuer/ui'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import { downloadCertificatePdfForPreview } from '@/lib/api/certificates'
import {
  downloadIssuerIssueAttachment,
  getIssuerIssue,
  getIssuerIssueTypeOptions,
  listIssuerIssues,
  updateIssuerIssueStatus,
  type IssueActivity,
  type IssueAttachment,
  type IssueStatus,
  type IssueType,
  type IssueTypeOption,
  type IssuerIssue,
  type IssuerIssueCounts,
  type IssuerIssueDetail,
} from '@/lib/api/issues'

const PAGE_SIZE = 8
type StatusFilter = IssueStatus | 'ALL'

const statusLabels: Record<StatusFilter, string> = {
  ALL: 'All issues',
  NEW: 'New',
  UNDER_REVIEW: 'Under review',
  RESOLVED: 'Resolved',
  DECLINED: 'Declined',
}

const statusTones: Record<IssueStatus, 'blue' | 'amber' | 'green' | 'gray'> = {
  NEW: 'blue',
  UNDER_REVIEW: 'amber',
  RESOLVED: 'green',
  DECLINED: 'gray',
}

const emptyCounts: IssuerIssueCounts = { all: 0, NEW: 0, UNDER_REVIEW: 0, RESOLVED: 0, DECLINED: 0 }

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function formatFileSize(size: number) {
  return size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`
}

function canTransition(current: IssueStatus, next: IssueStatus) {
  const transitions: Record<IssueStatus, IssueStatus[]> = {
    NEW: ['UNDER_REVIEW', 'RESOLVED', 'DECLINED'],
    UNDER_REVIEW: ['RESOLVED', 'DECLINED'],
    RESOLVED: ['UNDER_REVIEW'],
    DECLINED: ['UNDER_REVIEW'],
  }
  return transitions[current].includes(next)
}

export default function IssuesRaised() {
  const requireToken = useApiToken()
  const [status, setStatus] = useState<StatusFilter>('ALL')
  const [category, setCategory] = useState<IssueType | 'ALL'>('ALL')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const fetchIssues = useCallback(async (token: string) => {
    const filters = { status, category, search: debouncedSearch, page, pageSize: PAGE_SIZE }
    const result = await listIssuerIssues(token, filters)
    const lastPage = Math.max(1, Math.ceil(result.total / PAGE_SIZE))
    return page > lastPage
      ? listIssuerIssues(token, { ...filters, page: lastPage })
      : result
  }, [category, debouncedSearch, page, status])
  const { data, loading, error, reload } = useApiQuery(fetchIssues, 'Issuer issues could not be loaded.')
  const loadTypes = useCallback((token: string) => getIssuerIssueTypeOptions(token), [])
  const { data: issueTypesData, loading: typesLoading, error: typeError, reload: reloadTypes } = useApiQuery(loadTypes, 'Issue types could not be loaded.')
  const issues = data?.items ?? []
  const counts = data?.counts ?? emptyCounts
  const issueTypes: IssueTypeOption[] = useMemo(() => issueTypesData ?? [], [issueTypesData])
  const skipFirstFilterReload = useRef(true)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (skipFirstFilterReload.current) {
      skipFirstFilterReload.current = false
      return
    }
    void reload()
  }, [category, debouncedSearch, page, reload, status])

  const [detail, setDetail] = useState<IssuerIssueDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [detailRetry, setDetailRetry] = useState(0)
  const [updating, setUpdating] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState<IssueStatus | null>(null)
  const [downloadingAttachment, setDownloadingAttachment] = useState<number | null>(null)
  const [downloadError, setDownloadError] = useState('')
  const [certificateUri, setCertificateUri] = useState<string | null>(null)
  const [certificateLoading, setCertificateLoading] = useState(false)
  const [certificateError, setCertificateError] = useState('')
  const [certificatePreviewError, setCertificatePreviewError] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (selectedId === null) return
    let active = true
    const loadDetail = async () => {
      try {
        const result = await getIssuerIssue(await requireToken(), selectedId)
        if (active) setDetail(result)
      } catch (loadError) {
        if (active) setDetailError(loadError instanceof Error ? loadError.message : 'Issue details could not be loaded.')
      } finally {
        if (active) setDetailLoading(false)
      }
    }
    void loadDetail()
    return () => { active = false }
  }, [requireToken, selectedId, detailRetry])

  const openIssue = (issueId: number) => {
    setSelectedId(issueId)
    setDetail(null)
    setDetailLoading(true)
    setDetailError('')
    setActionError('')
    setDownloadError('')
    setNote('')
    setCertificateUri(null)
    setCertificateError('')
    setCertificatePreviewError('')
  }

  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([reload(), reloadTypes()])
    } finally {
      setRefreshing(false)
    }
  }

  const updateStatus = async (nextStatus: IssueStatus) => {
    if (!detail || updating || !canTransition(detail.status, nextStatus)) return
    setUpdating(true)
    setUpdatingStatus(nextStatus)
    setActionError('')
    setNotice('')
    try {
      const updated = await updateIssuerIssueStatus(await requireToken(), detail.id, nextStatus, note)
      setDetail(updated)
      setNote('')
      setNotice(`Issue ${updated.referenceNo} updated to ${statusLabels[updated.status]}.`)
      await reload()
    } catch (updateError) {
      setActionError(updateError instanceof Error ? updateError.message : 'The issue status could not be updated.')
    } finally {
      setUpdating(false)
      setUpdatingStatus(null)
    }
  }

  const downloadAttachment = async (attachment: IssueAttachment) => {
    if (!detail || downloadingAttachment !== null) return
    setDownloadingAttachment(attachment.id)
    setDownloadError('')
    try {
      const uri = await downloadIssuerIssueAttachment(await requireToken(), detail.id, attachment)
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.')
      await Sharing.shareAsync(uri, { mimeType: attachment.mimeType, dialogTitle: attachment.fileName })
    } catch (downloadError) {
      setDownloadError(downloadError instanceof Error ? downloadError.message : 'The attachment could not be downloaded.')
    } finally {
      setDownloadingAttachment(null)
    }
  }

  const loadCertificate = async () => {
    if (!detail) return
    setCertificateLoading(true)
    setCertificateError('')
    setCertificatePreviewError('')
    try {
      setCertificateUri(await downloadCertificatePdfForPreview(await requireToken(), detail.certificateId))
    } catch (loadError) {
      setCertificateError(loadError instanceof Error ? loadError.message : 'The certificate PDF could not be loaded.')
    } finally {
      setCertificateLoading(false)
    }
  }

  const categoryOptions = useMemo(() => [
    { value: 'ALL' as const, label: 'All issue types' },
    ...issueTypes.map(item => ({ value: item.value, label: item.label })),
  ], [issueTypes])

  const closeDetails = () => {
    if (updating || downloadingAttachment !== null) return
    setSelectedId(null)
    setDetail(null)
    setNote('')
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <View>
          <Text style={{ fontSize: 24, fontWeight: '700', color: H.navy }}>Issues raised</Text>
          <Text style={[is.cardDesc, { marginTop: 4 }]}>Review certificate corrections and requests submitted by credential holders.</Text>
        </View>
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {typeError ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{typeError}</Banner>
            <Button small variant="outline" label="Retry loading issue types" onPress={() => void reloadTypes()} />
          </View>
        ) : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{error}</Banner>
            <Button small variant="outline" label="Retry loading issuer issues" onPress={() => void reload()} />
          </View>
        ) : null}
        <TileGrid>
          <SummaryTile label="Total issues" value={counts.all} icon="chatbox-ellipses-outline" tone="blue" />
          <SummaryTile label="New requests" value={counts.NEW} icon="alert-circle-outline" tone="amber" />
          <SummaryTile label="Under review" value={counts.UNDER_REVIEW} icon="time-outline" tone="violet" />
          <SummaryTile label="Resolved" value={counts.RESOLVED} icon="checkmark-done-outline" tone="green" />
        </TileGrid>
        <Card style={{ gap: 12 }}>
          <Text style={is.cardTitle}>Issuer review queue</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(Object.keys(statusLabels) as StatusFilter[]).map(filter => (
              <Button key={filter} small variant={status === filter ? 'primary' : 'outline'}
                label={`${statusLabels[filter]} (${filter === 'ALL' ? counts.all : counts[filter]})`}
                onPress={() => { setStatus(filter); setPage(1) }} />
            ))}
          </View>
          <SearchBar value={search} onChangeText={value => { setSearch(value); setPage(1) }}
            placeholder="Search holder, email, certificate or issue ID" />
          <SelectField<IssueType | 'ALL'> label="Issue type" value={category} options={categoryOptions}
            disabled={typesLoading || !!typeError} onChange={value => { setCategory(value); setPage(1) }} />
        </Card>
        {loading && !data ? <ActivityIndicator color={H.brand} /> : null}
        {!loading && !error && issues.length === 0 ? <EmptyState>No matching issues. Try another search, category or status.</EmptyState> : null}
        {issues.length > 0 ? (
          <View style={is.listCard}>
            {issues.map((issue, index) => (
              <Pressable key={issue.id} accessibilityRole="button"
                style={({ pressed }) => [is.listRow, index === 0 && { borderTopWidth: 0 }, pressed && { backgroundColor: H.softBlue }]}
                onPress={() => openIssue(issue.id)}>
                <IssueRow issue={issue} issueTypes={issueTypes} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <Pagination page={data?.page ?? page} pageSize={PAGE_SIZE} total={data?.total ?? 0} noun="issues" onChange={setPage} />
      </HolderScreen>

      <IssueDetailDialog
        issue={detail}
        visible={selectedId !== null}
        loading={detailLoading}
        error={detailError}
        actionError={actionError}
        isUpdating={updating}
        updatingStatus={updatingStatus}
        note={note}
        onNoteChange={setNote}
        onClose={closeDetails}
        onRetry={() => {
          setDetailError('')
          setDetailLoading(true)
          setDetailRetry(value => value + 1)
        }}
        onStatusChange={statusValue => void updateStatus(statusValue)}
        issueTypes={issueTypes}
        onDownload={attachment => void downloadAttachment(attachment)}
        downloadingAttachment={downloadingAttachment}
        downloadError={downloadError}
        certificateUri={certificateUri}
        certificateLoading={certificateLoading}
        certificateError={certificateError}
        certificatePreviewError={certificatePreviewError}
        onCertificatePreviewError={setCertificatePreviewError}
        onLoadCertificate={() => void loadCertificate()}
      />
    </View>
  )
}

function IssueRow({ issue, issueTypes }: { issue: IssuerIssue; issueTypes: IssueTypeOption[] }) {
  const category = issueTypes.find(item => item.value === issue.issueType)?.label ?? issue.issueType
  return (
    <View style={{ gap: 6, alignItems: 'flex-start' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8 }}>
        <Text style={[is.rowTitle, { flex: 1 }]}>{issue.holderName}</Text>
        <StatusPill label={statusLabels[issue.status]} tone={statusTones[issue.status]} />
      </View>
      {issue.priority === 'HIGH' ? <StatusPill label="Priority" tone="red" /> : null}
      <Text style={is.rowSub}>{category}</Text>
      <Text style={is.rowMeta}>{issue.referenceNo} · {issue.certificateId}</Text>
      <Text style={is.rowMeta}>{formatDate(issue.submittedAt)}</Text>
      <Text style={is.rowSub} numberOfLines={2}>{issue.description}</Text>
    </View>
  )
}

function IssueDetailDialog({
  issue,
  visible,
  loading,
  error,
  actionError,
  isUpdating,
  updatingStatus,
  note,
  onNoteChange,
  onClose,
  onRetry,
  onStatusChange,
  issueTypes,
  onDownload,
  downloadingAttachment,
  downloadError,
  certificateUri,
  certificateLoading,
  certificateError,
  certificatePreviewError,
  onCertificatePreviewError,
  onLoadCertificate,
}: {
  issue: IssuerIssueDetail | null
  visible: boolean
  loading: boolean
  error: string
  actionError: string
  isUpdating: boolean
  updatingStatus: IssueStatus | null
  note: string
  onNoteChange: (value: string) => void
  onClose: () => void
  onRetry: () => void
  onStatusChange: (status: IssueStatus) => void
  issueTypes: IssueTypeOption[]
  onDownload: (attachment: IssueAttachment) => void
  downloadingAttachment: number | null
  downloadError: string
  certificateUri: string | null
  certificateLoading: boolean
  certificateError: string
  certificatePreviewError: string
  onCertificatePreviewError: (message: string) => void
  onLoadCertificate: () => void
}) {
  const closed = issue?.status === 'RESOLVED' || issue?.status === 'DECLINED'
  const currentStatus = issue?.status
  const options: IssueStatus[] = currentStatus === 'NEW'
    ? ['UNDER_REVIEW', 'RESOLVED', 'DECLINED']
    : currentStatus === 'UNDER_REVIEW'
      ? ['RESOLVED', 'DECLINED']
      : currentStatus === 'RESOLVED' || currentStatus === 'DECLINED'
        ? ['UNDER_REVIEW']
        : []
  const category = issue ? issueTypes.find(item => item.value === issue.issueType)?.label ?? issue.issueType : ''
  return (
    <Dialog visible={visible} onClose={onClose} title={category} subtitle={issue?.referenceNo}>
      {loading ? <ActivityIndicator color={H.brand} /> : null}
      {error ? (
        <View style={{ gap: 8 }}>
          <Banner tone="error">{error}</Banner>
          <Button small variant="outline" label="Retry issue details" onPress={onRetry} />
        </View>
      ) : null}
      {actionError ? <Banner tone="error">{actionError}</Banner> : null}
      {issue ? (
        <>
          <StatusPill label={statusLabels[issue.status]} tone={statusTones[issue.status]} />
          {issue.priority === 'HIGH' ? <StatusPill label="Priority" tone="red" /> : null}
          <View style={is.softBox}>
            <Text style={is.rowMeta}>Holder</Text>
            <Text style={is.rowTitle}>{issue.holderName}</Text>
            <Text style={is.rowSub} selectable>{issue.email}</Text>
          </View>
          <View style={is.softBox}>
            <Text style={is.rowMeta}>Submitted {formatDate(issue.submittedAt)}</Text>
            <Text style={is.rowMeta}>Request reference: {issue.referenceNo}</Text>
          </View>
          <Card style={{ gap: 8 }}>
            <Text style={is.cardTitle}>Related certificate</Text>
            <Text style={is.rowTitle}>{issue.credential}</Text>
            <Text style={is.mono}>{issue.certificateId}</Text>
            {certificateLoading ? <ActivityIndicator color={H.brand} /> : certificateError ? (
              <View style={{ gap: 8 }}>
                <Banner tone="error">{certificateError}</Banner>
                <Button small variant="outline" label="Retry certificate PDF" onPress={onLoadCertificate} />
              </View>
            ) : certificateUri ? (
              <>
                <View style={{ height: 300 }}>
                  <PdfPreview uri={certificateUri} scale={1} onLoadComplete={() => undefined} onPageChanged={() => undefined} onError={onCertificatePreviewError} />
                </View>
                {certificatePreviewError ? <Banner tone="error">{certificatePreviewError}</Banner> : null}
              </>
            ) : <Button small variant="outline" icon="eye-outline" label="View certificate PDF" onPress={onLoadCertificate} />}
          </Card>
          <View style={{ gap: 6 }}>
            <Text style={is.cardTitle}>Holder’s description</Text>
            <Text style={[is.rowSub, { padding: 12, borderWidth: 1, borderColor: H.divider, borderRadius: 10 }]}>{issue.description}</Text>
          </View>
          <Card style={{ gap: 8 }}>
            <Text style={is.cardTitle}>Supporting proof ({issue.attachments.length})</Text>
            {issue.attachments.length === 0 ? <Text style={is.rowMeta}>No attachments were submitted.</Text> : issue.attachments.map(attachment => (
              <View key={attachment.id} style={[is.softBox, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={is.rowTitle} numberOfLines={1}>{attachment.fileName}</Text>
                  <Text style={is.rowMeta}>{attachment.mimeType.startsWith('image/') ? 'Image' : 'PDF document'} · {formatFileSize(attachment.size)}</Text>
                </View>
                <Button small variant="outline" icon="download-outline"
                  label={downloadingAttachment === attachment.id ? 'Sharing…' : 'Download'}
                  loading={downloadingAttachment === attachment.id} disabled={downloadingAttachment !== null}
                  onPress={() => onDownload(attachment)} />
              </View>
            ))}
            {downloadError ? <Banner tone="error">{downloadError}</Banner> : null}
          </Card>
          <Card style={{ gap: 8 }}>
            <Text style={is.cardTitle}>Activity</Text>
            {issue.activity.length === 0 ? <Text style={is.rowMeta}>No activity recorded.</Text> : issue.activity.map((activity: IssueActivity) => (
              <View key={activity.id} style={{ borderBottomWidth: 1, borderBottomColor: H.divider, paddingVertical: 6, gap: 3 }}>
                <Text style={is.rowTitle}>{activity.label}</Text>
                <Text style={is.rowMeta}>{activity.actorName} · {activity.actorRole} · {formatDate(activity.createdAt)}</Text>
                {activity.note ? <Text style={is.rowSub}>{activity.note}</Text> : null}
              </View>
            ))}
          </Card>
          <Card style={{ gap: 10 }}>
            <Text style={is.cardTitle}>Review decision</Text>
            {closed ? <Text style={is.rowSub}>This request has been {statusLabels[issue.status].toLowerCase()}.</Text> : (
              <Text style={is.rowSub}>Check the submitted details and supporting documents before updating this issue.</Text>
            )}
            <TextField label="Review note" optional multiline maxLength={500} value={note} onChangeText={onNoteChange}
              placeholder="Add a note to the issue activity history." editable={!isUpdating} />
            <View style={is.actions}>
              {options.map(next => (
                <Button key={next} small variant={next === 'DECLINED' ? 'dangerOutline' : 'outline'}
                  label={next === 'UNDER_REVIEW' && closed ? 'Reopen' : next === 'UNDER_REVIEW' ? 'Start review' : next === 'RESOLVED' ? 'Resolve issue' : 'Decline request'}
                  loading={updatingStatus === next} disabled={isUpdating} onPress={() => onStatusChange(next)} />
              ))}
            </View>
          </Card>
        </>
      ) : null}
    </Dialog>
  )
}

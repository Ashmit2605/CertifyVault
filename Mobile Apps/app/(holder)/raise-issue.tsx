import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { Ionicons } from '@expo/vector-icons'
import { Pressable } from '@/components/ui/pressable'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { ConfirmModal, Dialog, SelectField } from '@/components/dashboard/overlays'
import {
  Banner,
  Button,
  EmptyState,
  FieldLabel,
  HolderScreen,
  LinkButton,
  PageTitle,
  StatusPill,
  TextField,
  type Tone,
} from '@/components/dashboard/ui'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import {
  createHolderIssue,
  downloadIssueAttachment,
  getHolderIssueDetail,
  getHolderIssues,
  getIssueCertificates,
  getIssueTypeOptions,
  type HolderIssue,
  type HolderIssueDetail,
  type IssueAttachment,
  type IssueStatus,
  type IssueType,
  type IssueTypeOption,
  type SelectedIssueFile,
} from '@/lib/api/issues'

const MAX_FILE_BYTES = 10 * 1024 * 1024
const EMPTY_ISSUES: HolderIssue[] = []
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
])
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}
const STATUS_OPTIONS: { value: IssueStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'NEW', label: 'Pending' },
  { value: 'UNDER_REVIEW', label: 'In review' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'DECLINED', label: 'Rejected' },
]
const STATUS_LABELS: Record<IssueStatus, string> = {
  NEW: 'Pending',
  UNDER_REVIEW: 'In review',
  RESOLVED: 'Resolved',
  DECLINED: 'Rejected',
}
const STATUS_TONES: Record<IssueStatus, Tone> = {
  NEW: 'amber',
  UNDER_REVIEW: 'blue',
  RESOLVED: 'green',
  DECLINED: 'red',
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(date)
}

function formatSize(bytes: number | null) {
  if (bytes === null) return 'Size unavailable'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function supportedMimeType(name: string, mimeType: string | null | undefined) {
  const normalized = mimeType?.toLowerCase().split(';')[0]
  if (normalized && ALLOWED_MIME_TYPES.has(normalized)) return normalized
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXTENSION[extension] ?? ''
}

export default function RaiseIssue() {
  const requireToken = useApiToken()
  const [selectedCertificateId, setSelectedCertificateId] = useState('')
  const [issueType, setIssueType] = useState<IssueType | ''>('')
  const [description, setDescription] = useState('')
  const [attachment, setAttachment] = useState<SelectedIssueFile | null>(null)
  const [statusFilter, setStatusFilter] = useState<IssueStatus | 'ALL'>('ALL')
  const [submitError, setSubmitError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [selectedIssueId, setSelectedIssueId] = useState<number | null>(null)
  const [issueDetail, setIssueDetail] = useState<HolderIssueDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<number | null>(null)
  const detailRequestId = useRef(0)

  useEffect(() => () => {
    detailRequestId.current += 1
  }, [])

  const loadPage = useCallback(async (token: string) => {
    const [certificates, issueTypes, issues] = await Promise.all([
      getIssueCertificates(token),
      getIssueTypeOptions(token),
      getHolderIssues(token),
    ])
    return { certificates, issueTypes, issues }
  }, [])
  const {
    data,
    loading,
    error: loadError,
    reload,
  } = useApiQuery(loadPage, 'Unable to load issue information.')

  const certificates = data?.certificates ?? []
  const issueTypes = data?.issueTypes ?? []
  const issues = data?.issues ?? EMPTY_ISSUES
  const selectedCertificate = certificates.find((item) => item.certificateId === selectedCertificateId)
  const visibleIssues = useMemo(
    () => statusFilter === 'ALL' ? issues : issues.filter((item) => item.status === statusFilter),
    [issues, statusFilter],
  )

  const chooseAttachment = async () => {
    setSubmitError('')
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: Array.from(ALLOWED_MIME_TYPES),
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (typeof asset.size === 'number' && asset.size > MAX_FILE_BYTES) {
        setSubmitError('Attachments must be 10 MB or smaller.')
        return
      }
      const mimeType = supportedMimeType(asset.name, asset.mimeType)
      if (!mimeType) {
        setSubmitError('Choose a PDF, PNG, JPEG, GIF, or WebP file.')
        return
      }
      setAttachment({
        uri: asset.uri,
        name: asset.name,
        mimeType,
        size: typeof asset.size === 'number' ? asset.size : null,
      })
    } catch (pickerError) {
      setSubmitError(pickerError instanceof Error ? pickerError.message : 'The attachment could not be selected.')
    }
  }

  const openIssue = async (issue: HolderIssue) => {
    const requestId = ++detailRequestId.current
    setSelectedIssueId(issue.id)
    setIssueDetail(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      const detail = await getHolderIssueDetail(await requireToken(), issue.id)
      if (requestId === detailRequestId.current) setIssueDetail(detail)
    } catch (loadDetailError) {
      if (requestId === detailRequestId.current) {
        setDetailError(loadDetailError instanceof Error ? loadDetailError.message : 'Issue details could not be loaded.')
      }
    } finally {
      if (requestId === detailRequestId.current) setDetailLoading(false)
    }
  }

  const closeIssue = () => {
    detailRequestId.current += 1
    setSelectedIssueId(null)
    setIssueDetail(null)
    setDetailError('')
    setDetailLoading(false)
    setDownloadingAttachmentId(null)
  }

  const submit = async () => {
    if (!selectedCertificate || !issueType || !description.trim() || submitting) return
    setSubmitting(true)
    setSubmitError('')
    setSuccessMessage('')
    try {
      const token = await requireToken()
      await createHolderIssue(token, selectedCertificate.certificateId, issueType, description.trim(), attachment ?? undefined)
      setSuccessMessage(`Your issue was submitted to ${selectedCertificate.issuer}. The issuer can now review your report.`)
      setSelectedCertificateId('')
      setIssueType('')
      setDescription('')
      setAttachment(null)
      setConfirmSubmit(false)
      await reload()
    } catch (submitFailure) {
      setSubmitError(submitFailure instanceof Error ? submitFailure.message : 'Unable to submit your issue.')
    } finally {
      setSubmitting(false)
    }
  }

  const openAttachment = async (file: IssueAttachment) => {
    if (!issueDetail || downloadingAttachmentId !== null) return
    const requestId = detailRequestId.current
    setDownloadingAttachmentId(file.id)
    setDetailError('')
    try {
      const uri = await downloadIssueAttachment(await requireToken(), issueDetail.id, file)
      if (requestId !== detailRequestId.current) return
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error('The system file viewer or share sheet is unavailable on this device.')
      }
      await Sharing.shareAsync(uri, {
        mimeType: file.mimeType,
        dialogTitle: file.fileName,
      })
    } catch (downloadError) {
      if (requestId === detailRequestId.current) {
        setDetailError(downloadError instanceof Error ? downloadError.message : 'The attachment could not be opened.')
      }
    } finally {
      if (requestId === detailRequestId.current) setDownloadingAttachmentId(null)
    }
  }

  const refresh = async () => {
    setRefreshing(true)
    await reload()
    setRefreshing(false)
  }

  const canSubmit = !!selectedCertificate && !!issueType && !!description.trim() && !submitting
  const selectedIssue = issues.find((issue) => issue.id === selectedIssueId)
  const selectedTypeLabel = issueTypes.find((item) => item.value === issueType)?.label ?? issueType

  return (
    <HolderScreen
      refreshControl={
        <RefreshControl
          refreshing={refreshing || (loading && data !== null)}
          onRefresh={() => void refresh()}
          tintColor={H.brand}
        />
      }
    >
      <PageTitle size={25} title="Raise an issue" subtitle="Found a mistake in your certificate? Report it to the issuer." />

      {successMessage ? <Banner tone="success">{successMessage}</Banner> : null}
      {loadError ? (
        <Banner tone="error" action={<Button label="Retry" small variant="outline" onPress={() => void reload()} />}>
          {loadError}
        </Banner>
      ) : null}

      <View style={s.card}>
        <Text style={s.cardTitle}>Select certificate</Text>
        <Text style={s.cardDesc}>Choose one of your claimed certificates that needs a correction.</Text>
        {loading && !data ? (
          <Text style={s.hint}>Loading your certificates…</Text>
        ) : certificates.length === 0 ? (
          <EmptyState>No claimed certificates are available for raising an issue.</EmptyState>
        ) : (
          <SelectField
            label="Certificate"
            value={selectedCertificateId}
            onChange={(value) => {
              setSelectedCertificateId(value)
              setSuccessMessage('')
              setSubmitError('')
            }}
            options={certificates.map((certificate) => ({
              value: certificate.certificateId,
              label: certificate.title,
              description: `${certificate.issuer} · ${certificate.certificateId}`,
            }))}
            placeholder="Select a certificate"
            disabled={submitting}
            required
          />
        )}
        {selectedCertificate ? (
          <View style={s.selectedCertificate}>
            <Text style={s.certificateTitle}>{selectedCertificate.title}</Text>
            <Text style={s.certificateMeta}>{selectedCertificate.issuer} · {selectedCertificate.certificateId}</Text>
            <View style={s.certificateFooter}>
              <Text style={s.certificateMeta}>
                Issued {selectedCertificate.issueDate ? formatDate(selectedCertificate.issueDate) : 'date unavailable'}
              </Text>
              <StatusPill
                label={selectedCertificate.status}
                tone={selectedCertificate.status.toLowerCase() === 'revoked' ? 'red' : 'green'}
              />
            </View>
          </View>
        ) : null}
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>Issue details</Text>
        <Text style={s.cardDesc}>The issuer will review the issue type and description you submit.</Text>
        <View style={{ gap: 18, marginTop: 16 }}>
          <SelectField<IssueType>
            label="Issue type"
            value={issueType}
            placeholder={loading && !data ? 'Loading issue types…' : 'Select an issue type'}
            onChange={(value) => {
              setIssueType(value)
              setSuccessMessage('')
              setSubmitError('')
            }}
            options={issueTypes.map((item: IssueTypeOption) => ({ value: item.value, label: item.label }))}
            disabled={submitting || issueTypes.length === 0}
            required
          />
          <View>
            <TextField
              label="Description"
              required
              multiline
              maxLength={500}
              value={description}
              onChangeText={(value) => {
                setDescription(value)
                setSuccessMessage('')
                setSubmitError('')
              }}
              placeholder="Describe the mistake and the correction needed..."
              editable={!submitting}
            />
            <Text style={s.counter}>{description.length}/500</Text>
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel optional>Supporting document</FieldLabel>
            {attachment ? (
              <View style={s.attachmentSelected}>
                <Ionicons name="document-attach-outline" size={18} color={H.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={s.attachmentName} numberOfLines={1}>{attachment.name}</Text>
                  <Text style={s.hint}>{formatSize(attachment.size)}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove attachment"
                  disabled={submitting}
                  hitSlop={8}
                  onPress={() => setAttachment(null)}
                >
                  <Ionicons name="close-circle" size={21} color={H.muted2} />
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select a supporting PDF or image"
                disabled={submitting}
                onPress={() => void chooseAttachment()}
                style={({ pressed }) => [s.upload, pressed && { backgroundColor: H.softBlue }]}
              >
                <Ionicons name="cloud-upload-outline" size={18} color={H.brand} />
                <Text style={s.uploadText}>Choose PDF or image (max 10 MB)</Text>
              </Pressable>
            )}
            <Text style={s.hint}>One PDF, PNG, JPEG, GIF, or WebP file may be attached.</Text>
          </View>
        </View>
        {submitError ? <Banner tone="error">{submitError}</Banner> : null}
        <Button
          label="Submit to issuer"
          icon="send-outline"
          disabled={!canSubmit}
          onPress={() => setConfirmSubmit(true)}
          style={{ marginTop: 22 }}
        />
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>My raised issues</Text>
        <Text style={s.cardDesc}>Review each issue’s status and the issuer’s response.</Text>
        {data && issues.length > 0 ? (
          <SelectField<IssueStatus | 'ALL'>
            label="Filter by status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_OPTIONS}
          />
        ) : null}
        {loading && !data ? (
          <Text style={s.hint}>Loading your raised issues…</Text>
        ) : loadError ? (
          <Text style={s.inlineError}>Your issue list is unavailable. Use Retry above to try again.</Text>
        ) : visibleIssues.length === 0 ? (
          <EmptyState>
            {issues.length === 0 ? 'You haven’t raised any issues yet.' : 'No issues match this status filter.'}
          </EmptyState>
        ) : (
          <View style={s.issueList}>
            {visibleIssues.map((issue) => (
              <Pressable
                key={issue.id}
                accessibilityRole="button"
                accessibilityLabel={`View issue ${issue.referenceNo}, ${issue.credential}, ${STATUS_LABELS[issue.status]}`}
                onPress={() => void openIssue(issue)}
                style={({ pressed }) => [s.issueRow, pressed && { backgroundColor: H.softBlue2 }]}
              >
                <View style={s.issueIcon}>
                  <Ionicons name="document-text-outline" size={17} color={H.brand} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.certificateTitle} numberOfLines={2}>{issue.credential}</Text>
                  <Text style={s.issueMeta}>
                    {issue.referenceNo} · {issueTypes.find((item) => item.value === issue.issueType)?.label ?? issue.issueType}
                  </Text>
                  <Text style={s.issueMeta}>{formatDate(issue.submittedAt)}</Text>
                  {issue.latestIssuerNote ? (
                    <Text style={s.issuerNote} numberOfLines={3}>Issuer note: {issue.latestIssuerNote}</Text>
                  ) : null}
                </View>
                <View style={s.issueStatus}>
                  <StatusPill label={STATUS_LABELS[issue.status]} tone={STATUS_TONES[issue.status]} />
                  <Ionicons name="chevron-forward" size={16} color={H.muted2} />
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <ConfirmModal
        visible={confirmSubmit}
        title="Submit issue to issuer?"
        message={`Submit “${selectedTypeLabel}” for “${selectedCertificate?.title ?? 'this certificate'}”?${attachment ? ` Attachment: ${attachment.name} (${formatSize(attachment.size)}).` : ''}`}
        confirmLabel="Submit issue"
        onConfirm={() => void submit()}
        onCancel={() => { if (!submitting) setConfirmSubmit(false) }}
        destructive={false}
        busy={submitting}
        icon={{ name: 'document-text-outline', color: H.brand, bg: H.blueBg }}
      />

      <Dialog
        visible={selectedIssueId !== null}
        onClose={closeIssue}
        title={issueDetail?.referenceNo ?? selectedIssue?.referenceNo ?? 'Issue details'}
        subtitle={issueDetail?.credential ?? selectedIssue?.credential}
      >
        {detailLoading ? <Text style={s.hint}>Loading issue details…</Text> : null}
        {detailError ? (
          <Banner
            tone="error"
            action={selectedIssue ? <LinkButton label="Retry" onPress={() => void openIssue(selectedIssue)} color={H.roseDark} /> : undefined}
          >
            {detailError}
          </Banner>
        ) : null}
        {issueDetail ? (
          <>
            <View style={s.detailStatusRow}>
              <StatusPill label={STATUS_LABELS[issueDetail.status]} tone={STATUS_TONES[issueDetail.status]} />
              <Text style={s.detailMeta}>{issueDetail.priority === 'HIGH' ? 'High priority' : 'Normal priority'}</Text>
            </View>
            <DetailField label="Certificate ID" value={issueDetail.certificateId} />
            <DetailField label="Issue type" value={issueTypes.find((item) => item.value === issueDetail.issueType)?.label ?? issueDetail.issueType} />
            <DetailField label="Submitted" value={formatDate(issueDetail.submittedAt)} />
            <DetailField label="Description" value={issueDetail.description} />

            <Text style={s.detailHeading}>Attachments</Text>
            {issueDetail.attachments.length === 0 ? (
              <Text style={s.hint}>No supporting attachments were submitted.</Text>
            ) : issueDetail.attachments.map((file) => (
              <View key={file.id} style={s.detailAttachment}>
                <View style={{ flex: 1 }}>
                  <Text style={s.attachmentName} numberOfLines={2}>{file.fileName}</Text>
                  <Text style={s.hint}>{file.mimeType} · {formatSize(file.size)}</Text>
                </View>
                <Button
                  label="Open"
                  icon="open-outline"
                  small
                  variant="outline"
                  loading={downloadingAttachmentId === file.id}
                  disabled={downloadingAttachmentId !== null}
                  onPress={() => void openAttachment(file)}
                />
              </View>
            ))}

            <Text style={s.detailHeading}>Status history</Text>
            {issueDetail.activity.length === 0 ? (
              <Text style={s.hint}>No status history is available.</Text>
            ) : issueDetail.activity.map((activity) => (
              <View key={activity.id} style={s.activityRow}>
                <View style={s.activityDot} />
                <View style={{ flex: 1 }}>
                  <Text style={s.activityTitle}>{activity.label}</Text>
                  <Text style={s.hint}>{activity.actorName} · {formatDate(activity.createdAt)}</Text>
                  {activity.note ? <Text style={s.activityNote}>{activity.note}</Text> : null}
                </View>
              </View>
            ))}
          </>
        ) : null}
      </Dialog>
    </HolderScreen>
  )
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 3 }}>
      <Text style={s.detailLabel}>{label}</Text>
      <Text style={s.detailValue}>{value}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, padding: 18, gap: 14, ...cardShadow },
  cardTitle: { fontSize: 16, fontWeight: '600', color: H.navy },
  cardDesc: { marginTop: -10, fontSize: 13, color: H.muted, lineHeight: 19 },
  hint: { fontSize: 12, color: H.muted2, lineHeight: 17 },
  inlineError: { marginTop: 12, textAlign: 'center', color: H.roseDark, fontSize: 13 },
  selectedCertificate: { borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: H.softBlue2, padding: 13, gap: 5 },
  certificateTitle: { fontSize: 14, fontWeight: '600', color: H.navy },
  certificateMeta: { fontSize: 12, color: H.muted },
  certificateFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  counter: { marginTop: 4, textAlign: 'right', fontSize: 12, color: H.muted2 },
  upload: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#C9D7F2', backgroundColor: H.softBlue2, paddingHorizontal: 14, paddingVertical: 12 },
  uploadText: { flex: 1, fontSize: 13, color: H.text2 },
  attachmentSelected: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: H.softBlue2, padding: 12 },
  attachmentName: { fontSize: 13, fontWeight: '500', color: H.navy },
  issueList: { marginTop: 2 },
  issueRow: { minHeight: 76, flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingVertical: 14, borderTopWidth: 1, borderTopColor: H.divider },
  issueIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: H.blueBg, alignItems: 'center', justifyContent: 'center' },
  issueMeta: { marginTop: 4, fontSize: 11.5, color: H.muted },
  issueStatus: { alignItems: 'flex-end', gap: 8 },
  issuerNote: { marginTop: 7, color: H.text2, fontSize: 11.5, lineHeight: 16 },
  detailStatusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  detailMeta: { fontSize: 12, color: H.muted },
  detailLabel: { fontSize: 11, color: H.muted2, textTransform: 'uppercase', letterSpacing: 0.3 },
  detailValue: { fontSize: 13, color: H.text2, lineHeight: 19 },
  detailHeading: { marginTop: 4, fontSize: 14, fontWeight: '600', color: H.navy },
  detailAttachment: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 10, borderWidth: 1, borderColor: H.inputBorder, padding: 11 },
  activityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 7 },
  activityDot: { width: 9, height: 9, marginTop: 5, borderRadius: 5, backgroundColor: H.brand },
  activityTitle: { fontSize: 13, fontWeight: '500', color: H.navy },
  activityNote: { marginTop: 5, fontSize: 12, color: H.text2, lineHeight: 17 },
})

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native'
import * as Crypto from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import * as ImagePicker from 'expo-image-picker'
import * as Sharing from 'expo-sharing'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, Checkbox, FieldLabel, HolderScreen, LinkButton, TextField, useToast } from '@/components/dashboard/ui'
import { CertStatusPill, PageHeader, SegmentedTabs, issuerStyles as is } from '@/components/issuer/ui'
import {
  MAX_BULK_DOCUMENTS,
  MAX_BULK_FILE_BYTES,
  buildCsvTemplate,
  getDynamicTemplateFields,
  parseBulkRows,
  parseBulkWorkbook,
  parseCsv,
  type BulkRow,
} from '@/components/issuer/bulkCsv'
import {
  createBulkImportJob,
  downloadAndShareCertificatePdf,
  downloadAndShareConsolidatedBatchPdf,
  getCertificate,
  getBulkConsolidationStatus,
  getBulkImportJob,
  issueCertificate,
  listActiveBulkImportJobs,
  listBulkImportHistory,
  queueIssuerClaimInvitation,
  retryBulkConsolidation,
  retryRegistration,
  type ActiveBulkImportJob,
  type BatchConsolidationSummary,
  type BulkImportJob,
  type CertificateIssueInput,
  type CertificateRecord,
} from '@/lib/api/certificates'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import { listCertificateTemplates, templateHasQrCode, type CertificateTemplate } from '@/lib/api/templates'

type Tab = 'single' | 'bulk'
const DATE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EVIDENCE = 'Issuer confirmed this recipient email against institution-held records before issuing the credential.'

const todayIso = () => new Date().toISOString().slice(0, 10)
const emptyForm = (): CertificateIssueInput => ({
  studentName: '',
  certificateNumber: null,
  certificateType: 'degree',
  title: '',
  course: '',
  grade: null,
  issueDate: todayIso(),
  expiryDate: null,
})

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export default function IssueCertificateScreen() {
  const requireToken = useApiToken()
  const templatesQuery = useApiQuery(listCertificateTemplates, 'Unable to load certificate templates.')
  const [tab, setTab] = useState<Tab>('single')
  const [templateId, setTemplateId] = useState<number | ''>('')
  const [refreshing, setRefreshing] = useState(false)
  const bulkRefresh = useRef<(() => Promise<void>) | null>(null)
  const registerBulkRefresh = useCallback((callback: (() => Promise<void>) | null) => {
    bulkRefresh.current = callback
  }, [])
  const usableTemplates = (templatesQuery.data ?? []).filter(
    template => template.status === 'active' && templateHasQrCode(template),
  )
  const template = usableTemplates.find(item => item.id === templateId)

  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([
        templatesQuery.reload(),
        tab === 'bulk' ? bulkRefresh.current?.() ?? Promise.resolve() : Promise.resolve(),
      ])
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <PageHeader title="Issue Certificate" description="Generate a signed, verifiable certificate for a student" />
      <SegmentedTabs options={[{ value: 'single', label: 'Single issuance' }, { value: 'bulk', label: 'Bulk upload' }]} value={tab} onChange={setTab} />

      <Card style={{ gap: 8 }}>
        <SelectField<number | ''>
          label="Certificate design"
          value={templateId}
          placeholder="Built-in certificate layout"
          options={usableTemplates.map(item => ({
            value: item.id,
            label: item.templateName,
            description: `${item.pageSize} · ${item.orientation}`,
          }))}
          onChange={setTemplateId}
        />
        {templateId !== '' ? <LinkButton label="Use the built-in layout instead" onPress={() => setTemplateId('')} /> : null}
        {templatesQuery.loading && !templatesQuery.data ? <ActivityIndicator color={H.brand} /> : null}
        {templatesQuery.error ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{templatesQuery.error}</Banner>
            <Button small variant="outline" label="Retry loading templates" onPress={() => void templatesQuery.reload()} />
          </View>
        ) : null}
        <Text style={s.hint}>
          {template
            ? 'Dynamic values are taken from this saved template. Static fields are filled in the Designer.'
            : 'Choose an active template or use the built-in layout.'}
        </Text>
      </Card>

      {tab === 'single'
        ? <SingleIssuance template={template} requireToken={requireToken} />
        : <BulkUpload
            template={template}
            requireToken={requireToken}
            registerRefresh={registerBulkRefresh}
          />}
    </HolderScreen>
  )
}

function SingleIssuance({
  template,
  requireToken,
}: {
  template?: CertificateTemplate
  requireToken: () => Promise<string>
}) {
  const router = useRouter()
  const [form, setForm] = useState(emptyForm)
  const [recipientEmail, setRecipientEmail] = useState('')
  const [institutionReference, setInstitutionReference] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [attested, setAttested] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [issued, setIssued] = useState<CertificateRecord | null>(null)
  const [invitationMessage, setInvitationMessage] = useState('')
  const [toast, showToast] = useToast()
  const dynamicFields = getDynamicTemplateFields(template)

  useEffect(() => {
    setValues({})
    setErrors({})
  }, [template?.id, template?.version?.id])

  const setField = (key: keyof CertificateIssueInput) => (value: string) => {
    setForm(current => ({ ...current, [key]: value }))
    setErrors(current => ({ ...current, [key]: '' }))
  }

  const validate = () => {
    const next: Record<string, string> = {}
    if (!form.studentName?.trim()) next.studentName = 'Student name is required.'
    if (!template && !form.title?.trim()) next.title = 'Certificate title is required.'
    if (!template && !form.course?.trim()) next.course = 'Degree / course is required.'
    if (recipientEmail.trim() && !EMAIL.test(recipientEmail.trim())) next.email = 'Enter a valid email address.'
    if (recipientEmail.trim() && !attested) next.attested = 'Confirm the email attestation to send claim invitations.'
    if (!DATE.test(form.issueDate)) next.issueDate = 'Use YYYY-MM-DD.'
    if (form.expiryDate && !DATE.test(form.expiryDate)) next.expiryDate = 'Use YYYY-MM-DD.'
    if (form.expiryDate && form.expiryDate < form.issueDate) next.expiryDate = 'Expiry date must be after the issue date.'
    if (template && !template.version?.id) next.template = 'The selected template has no saved version.'
    for (const field of dynamicFields) {
      if (field.required && !values[field.name]?.trim()) next[`tpl:${field.name}`] = `${field.name} is required.`
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const submit = async () => {
    if (busy || !validate()) return
    setBusy(true)
    setError('')
    try {
      const email = recipientEmail.trim() || null
      const certificate = await issueCertificate(await requireToken(), {
        ...form,
        studentName: form.studentName.trim(),
        certificateNumber: form.certificateNumber?.trim() || null,
        certificateType: 'degree',
        title: template?.templateName ?? form.title.trim(),
        course: template?.templateName ?? form.course.trim(),
        grade: form.grade?.trim() || null,
        expiryDate: form.expiryDate?.trim() || null,
        recipientDetails: {
          email,
          institutionReference: institutionReference.trim() || null,
          contactVerified: Boolean(email && attested),
          ...(email && attested ? { contactVerificationEvidence: EVIDENCE } : {}),
        },
        ...(template ? {
          templateId: template.id,
          templateVersionId: template.version?.id,
          templateValues: values,
        } : {}),
      })
      setIssued(certificate)
      setInvitationMessage('')
    } catch (issueError) {
      setError(errorText(issueError, 'Certificate issuance failed.'))
    } finally {
      setBusy(false)
    }
  }

  const retry = async () => {
    if (!issued) return
    setBusy(true)
    setError('')
    try {
      setIssued(await retryRegistration(await requireToken(), issued.certificateId))
    } catch (retryError) {
      setError(errorText(retryError, 'Registration retry failed.'))
    } finally {
      setBusy(false)
    }
  }

  const invite = async () => {
    if (!issued || issued.status !== 'issued' || !recipientEmail.trim() || !attested) return
    setBusy(true)
    setError('')
    setInvitationMessage('')
    try {
      const token = await requireToken()
      await queueIssuerClaimInvitation(token, issued.certificateId)
      setIssued(await getCertificate(token, issued.certificateId))
      setInvitationMessage('Claim invitation queued. Delivery status is available in the credential record.')
    } catch (invitationError) {
      setError(errorText(invitationError, 'The invitation could not be queued.'))
    } finally {
      setBusy(false)
    }
  }

  const download = async () => {
    if (!issued || issued.status !== 'issued') return
    setBusy(true)
    setError('')
    try {
      await downloadAndShareCertificatePdf(await requireToken(), issued.certificateId)
      showToast(`${issued.certificateId}.pdf saved and ready to share.`)
    } catch (downloadError) {
      setError(errorText(downloadError, 'Certificate download failed.'))
    } finally {
      setBusy(false)
    }
  }

  const pickImage = async (field: string) => {
    setError('')
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
      if (picked.canceled) return
      const asset = picked.assets[0]
      const mimeType = asset.mimeType?.toLowerCase()
      if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
        throw new Error('Template image fields accept PNG or JPEG files.')
      }
      const info = await FileSystem.getInfoAsync(asset.uri)
      const size = asset.fileSize ?? (info.exists && !info.isDirectory ? info.size : undefined)
      if (size === undefined || size > 7_000_000) {
        throw new Error('Template images must be smaller than 7 MB.')
      }
      const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 })
      setValues(current => ({ ...current, [field]: `data:${mimeType};base64,${base64}` }))
      setErrors(current => ({ ...current, [`tpl:${field}`]: '' }))
    } catch (imageError) {
      setError(errorText(imageError, 'The selected image could not be read.'))
    }
  }

  const reset = () => {
    setForm(emptyForm())
    setRecipientEmail('')
    setInstitutionReference('')
    setValues({})
    setAttested(false)
    setErrors({})
    setError('')
    setIssued(null)
    setInvitationMessage('')
  }

  if (issued) {
    return (
      <View style={{ gap: 18 }}>
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={is.cardTitle}>{issued.title}</Text>
              <Text style={is.mono} selectable>{issued.certificateId}</Text>
            </View>
            <CertStatusPill status={issued.status} />
          </View>
          {issued.status === 'issued' ? <Banner tone="success">Blockchain registration confirmed.</Banner> : null}
          {issued.status === 'registration_failed' ? <Banner tone="error">Registration failed. The private PDF is not available until confirmation.</Banner> : null}
          {issued.status === 'pending_registration' ? <Banner tone="warning">Registration submitted. The certificate is not issued until confirmation.</Banner> : null}
          {invitationMessage ? <Banner tone="info">{invitationMessage}</Banner> : null}
          {error ? <Banner tone="error">{error}</Banner> : null}
          <View style={is.actions}>
            {issued.status === 'issued' ? <Button label="Download PDF" icon="download-outline" variant="outline" loading={busy} disabled={busy} onPress={() => void download()} /> : null}
            {issued.status === 'issued' && recipientEmail.trim() && attested ? (
              <Button label="Send claim invitation" icon="send-outline" loading={busy} disabled={busy || !!invitationMessage} onPress={() => void invite()} />
            ) : null}
            {issued.status === 'registration_failed' || issued.status === 'pending_registration' ? (
              <Button label="Check / retry registration" icon="refresh" loading={busy} disabled={busy} onPress={() => void retry()} />
            ) : null}
            <Button label="Issue another" variant="outline" icon="add" disabled={busy} onPress={reset} />
            <Button label="Certificates" variant="ghost" onPress={() => router.navigate('/(issuer)/certificates')} />
          </View>
        </Card>
        {toast}
      </View>
    )
  }

  return (
    <View style={{ gap: 18 }}>
      <Card style={{ gap: 14 }}>
        {!template ? (
          <>
            <TextField label="Certificate title" required value={form.title ?? ''} onChangeText={setField('title')} placeholder="Bachelor of Technology" error={errors.title} />
            <TextField label="Degree / course" required value={form.course ?? ''} onChangeText={setField('course')} placeholder="Computer Engineering" error={errors.course} />
            <TextField label="Grade / CGPA" optional value={form.grade ?? ''} onChangeText={setField('grade')} placeholder="8.5 CGPA" />
          </>
        ) : null}
        <TextField label="Student name" required value={form.studentName} onChangeText={setField('studentName')} placeholder="e.g. Aditi Rao" error={errors.studentName} />
        <TextField label="Recipient email" optional value={recipientEmail} onChangeText={value => {
          setRecipientEmail(value)
          setErrors(current => ({ ...current, email: '' }))
        }} placeholder="student@example.edu" keyboardType="email-address" autoCapitalize="none" error={errors.email} />
        {recipientEmail.trim() ? (
          <View>
            <Checkbox checked={attested} onChange={value => {
              setAttested(value)
              setErrors(current => ({ ...current, attested: '' }))
            }} label="I verified this email address against institution-held records and authorize claim invitations to it." />
            {errors.attested ? <Text style={s.error}>{errors.attested}</Text> : null}
          </View>
        ) : null}
        <TextField label="Institution reference" optional value={institutionReference} onChangeText={setInstitutionReference} placeholder="STU-2026-041" />
        <TextField label="Certificate number" optional value={form.certificateNumber ?? ''} onChangeText={setField('certificateNumber')} placeholder="PCCOE/2026/0001" />
        <TextField label="Issue date" required value={form.issueDate} onChangeText={setField('issueDate')} placeholder="YYYY-MM-DD" error={errors.issueDate} />
        <TextField label="Expiry date" optional value={form.expiryDate ?? ''} onChangeText={setField('expiryDate')} placeholder="YYYY-MM-DD" error={errors.expiryDate} />

        {dynamicFields.length > 0 ? (
          <View style={{ gap: 14 }}>
            <Text style={s.groupTitle}>Template fields</Text>
            {dynamicFields.map(field => field.type === 'image' ? (
              <View key={field.name} style={{ gap: 6 }}>
                <FieldLabel required={field.required}>{field.name}</FieldLabel>
                <Button small variant="outline" icon="image-outline" style={{ alignSelf: 'flex-start' }}
                  label={values[field.name] ? 'Change image' : 'Choose image'}
                  disabled={busy}
                  onPress={() => void pickImage(field.name)} />
                {values[field.name] ? <Text style={s.hint}>Image selected</Text> : null}
                {errors[`tpl:${field.name}`] ? <Text style={s.error}>{errors[`tpl:${field.name}`]}</Text> : null}
              </View>
            ) : (
              <TextField key={field.name} label={field.name} required={field.required} value={values[field.name] ?? ''}
                placeholder={field.type === 'date' ? 'YYYY-MM-DD' : undefined}
                error={errors[`tpl:${field.name}`]}
                onChangeText={value => {
                  setValues(current => ({ ...current, [field.name]: value }))
                  setErrors(current => ({ ...current, [`tpl:${field.name}`]: '' }))
                }} />
            ))}
          </View>
        ) : null}
        {errors.template ? <Banner tone="error">{errors.template}</Banner> : null}
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button label={busy ? 'Generating and registering…' : 'Review & issue'} icon="shield-checkmark-outline" loading={busy} disabled={busy} onPress={() => void submit()} />
      </Card>

      <View style={s.preview}>
        <Text style={s.previewEyebrow}>{template?.templateName ?? 'Built-in certificate'}</Text>
        <Text style={s.previewTitle}>{template?.templateName ?? (form.title || 'Certificate title')}</Text>
        <Text style={s.previewText}>This is to certify that</Text>
        <Text style={s.previewName}>{form.studentName || 'Student name'}</Text>
        <Text style={s.previewText}>has completed</Text>
        <Text style={s.previewCourse}>{template?.templateName ?? (form.course || 'Degree / course')}</Text>
        {form.grade ? <Text style={s.previewMeta}>Grade / CGPA: {form.grade}</Text> : null}
        <Text style={s.previewMeta}>Issue date: {form.issueDate || '—'}</Text>
      </View>
    </View>
  )
}

function BulkUpload({
  template,
  requireToken,
  registerRefresh,
}: {
  template?: CertificateTemplate
  requireToken: () => Promise<string>
  registerRefresh: (callback: (() => Promise<void>) | null) => void
}) {
  const [rows, setRows] = useState<BulkRow[]>([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [activeJobs, setActiveJobs] = useState<ActiveBulkImportJob[]>([])
  const [history, setHistory] = useState<BatchConsolidationSummary[]>([])
  const [currentJob, setCurrentJob] = useState<BulkImportJob | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [summary, setSummary] = useState<BulkRow[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wakePoll = useRef<(() => void) | null>(null)
  const polling = useRef(false)
  const dynamicFields = getDynamicTemplateFields(template)
  const validCount = rows.filter(row => row.input).length
  const failedRows = summary?.filter(row => row.resultStatus === 'failed').length ?? 0
  const createdRows = summary?.filter(row => row.resultStatus === 'issued').length ?? 0
  const notSubmittedRows = summary?.filter(row => !row.resultStatus).length ?? 0

  const loadBulkData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const token = await requireToken()
      const [jobs, batches] = await Promise.all([
        listActiveBulkImportJobs(token),
        listBulkImportHistory(token, 20),
      ])
      setActiveJobs(jobs)
      setHistory(batches)
    } catch (loadError) {
      setError(errorText(loadError, 'Bulk import information could not be loaded.'))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [requireToken])

  useFocusEffect(useCallback(() => {
    void loadBulkData()
  }, [loadBulkData]))

  useEffect(() => {
    registerRefresh(() => loadBulkData(true))
    return () => registerRefresh(null)
  }, [loadBulkData, registerRefresh])

  useEffect(() => () => {
    polling.current = false
    wakePoll.current?.()
  }, [])

  const pendingConsolidations = useMemo(() => history.filter(batch =>
    batch.batchStatus === 'completed' &&
    (batch.consolidationStatus === 'pending' || batch.consolidationStatus === 'processing'),
  ), [history])
  useEffect(() => {
    if (pendingConsolidations.length === 0) return
    const interval = setInterval(() => {
      void (async () => {
        try {
          const token = await requireToken()
          const statuses = await Promise.all(pendingConsolidations.map(batch =>
            getBulkConsolidationStatus(token, batch.jobId),
          ))
          setHistory(current => current.map(batch =>
            statuses.find(status => status.jobId === batch.jobId) ?? batch,
          ))
        } catch (statusError) {
          setError(errorText(statusError, 'Consolidated PDF status could not be refreshed.'))
        }
      })()
    }, 3000)
    return () => clearInterval(interval)
  }, [pendingConsolidations, requireToken])

  const refresh = async () => {
    setRefreshing(true)
    await loadBulkData(true)
  }

  const saveCsvTemplate = async () => {
    if (!FileSystem.documentDirectory) {
      setError('Document storage is unavailable on this device.')
      return
    }
    setBusyId(-1)
    setError('')
    try {
      const fileUri = `${FileSystem.documentDirectory}certifyvault-certificates-template.csv`
      await FileSystem.writeAsStringAsync(fileUri, buildCsvTemplate(template), { encoding: FileSystem.EncodingType.UTF8 })
      if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is not available on this device.')
      await Sharing.shareAsync(fileUri, { mimeType: 'text/csv', dialogTitle: 'Share CSV template', UTI: 'public.comma-separated-values-text' })
    } catch (saveError) {
      setError(errorText(saveError, 'The CSV template could not be saved.'))
    } finally {
      setBusyId(null)
    }
  }

  const loadFile = async () => {
    setError('')
    setRows([])
    setSummary(null)
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        copyToCacheDirectory: true,
      })
      if (picked.canceled) return
      const file = picked.assets[0]
      const info = await FileSystem.getInfoAsync(file.uri)
      const size = file.size ?? (info.exists && !info.isDirectory ? info.size : undefined)
      if (size === undefined || size > MAX_BULK_FILE_BYTES) {
        throw new Error('Spreadsheet files must be smaller than 1 MB.')
      }
      const extension = file.name.split('.').pop()?.toLowerCase()
      const parsed = extension === 'csv'
        ? parseBulkRows(parseCsv(await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.UTF8 })), template)
        : extension === 'xlsx'
          ? parseBulkWorkbook(
              Uint8Array.from(atob(await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 })), char => char.charCodeAt(0)),
              template,
            )
          : (() => { throw new Error('Choose a CSV or Excel workbook (.xlsx) file.') })()
      setRows(parsed)
      setFileName(file.name)
    } catch (parseError) {
      setError(errorText(parseError, 'The spreadsheet could not be read.'))
    }
  }

  const pollJob = async (jobId: number, validRows: BulkRow[] = []): Promise<BulkImportJob | null> => {
    polling.current = true
    let interval = 3000
    try {
      while (polling.current) {
        const job = await getBulkImportJob(await requireToken(), jobId)
        setCurrentJob(job)
        if (validRows.length) {
          const documentByRow = new Map(job.documents.map(document => [document.rowNumber, document]))
          setRows(current => current.map(row => {
            const validIndex = validRows.findIndex(valid => valid.line === row.line)
            const document = validIndex >= 0 ? documentByRow.get(validIndex + 1) : undefined
            return document ? {
              ...row,
              resultCertificateId: document.certificateId ?? undefined,
              resultStatus: document.status,
              resultError: document.error ?? undefined,
            } : row
          }))
        }
        setProgress(job.completedDocuments)
        if (['completed', 'completed_with_errors', 'failed'].includes(job.status)) return job
        await new Promise<void>(resolve => {
          const wake = () => {
            if (timer.current) clearTimeout(timer.current)
            timer.current = null
            wakePoll.current = null
            resolve()
          }
          wakePoll.current = wake
          timer.current = setTimeout(wake, interval)
        })
        interval = Math.min(interval * 2, 30000)
      }
      return null
    } finally {
      polling.current = false
    }
  }

  const queue = async () => {
    if (!validCount || processing) return
    const validRows = rows.filter((row): row is BulkRow & { input: NonNullable<BulkRow['input']> } => row.input !== null)
    setProcessing(true)
    setProgress(0)
    setCurrentJob(null)
    setError('')
    try {
      const job = await createBulkImportJob(await requireToken(), Crypto.randomUUID(), validRows.map(({ input }) => ({
        studentName: input.studentName,
        certificateNumber: input.certificateNumber,
        certificateType: input.certificateType,
        title: input.title,
        course: input.course,
        grade: input.grade,
        issueDate: input.issueDate,
        expiryDate: input.expiryDate,
        recipientEmail: input.recipientEmail,
        institutionReference: input.institutionReference,
        templateId: input.templateId ? String(input.templateId) : null,
        templateVersionId: input.templateVersionId ? String(input.templateVersionId) : null,
        templateValuesJson: input.templateValues ? JSON.stringify(input.templateValues) : null,
      })))
      setCurrentJob(job)
      const complete = await pollJob(job.id, validRows)
      if (complete) {
        setCurrentJob(complete)
        setSummary(rows.map(row => {
          const validIndex = validRows.findIndex(valid => valid.line === row.line)
          const document = validIndex >= 0 ? complete.documents.find(item => item.rowNumber === validIndex + 1) : undefined
          return document ? {
            ...row,
            resultCertificateId: document.certificateId ?? undefined,
            resultStatus: document.status,
            resultError: document.error ?? undefined,
          } : row
        }))
        await loadBulkData(true)
      }
    } catch (queueError) {
      setError(errorText(queueError, 'Bulk issuance could not start.'))
    } finally {
      setProcessing(false)
    }
  }

  const resume = async (jobId: number) => {
    setProcessing(true)
    setError('')
    setCurrentJob(null)
    try {
      const job = await pollJob(jobId)
      if (job) {
        setCurrentJob(job)
        await loadBulkData(true)
      }
    } catch (resumeError) {
      setError(errorText(resumeError, 'The bulk job could not be resumed.'))
    } finally {
      setProcessing(false)
    }
  }

  const stopTracking = () => {
    polling.current = false
    wakePoll.current?.()
    setProcessing(false)
  }

  const runConsolidationAction = async (
    batch: BatchConsolidationSummary,
    action: (token: string) => Promise<void>,
  ) => {
    setBusyId(batch.jobId)
    setError('')
    try {
      await action(await requireToken())
      await loadBulkData(true)
    } catch (actionError) {
      setError(errorText(actionError, 'The batch PDF action could not be completed.'))
    } finally {
      setBusyId(null)
    }
  }

  const clear = () => {
    setRows([])
    setFileName('')
    setError('')
    setSummary(null)
    setCurrentJob(null)
    setProgress(0)
  }

  return (
    <View style={{ gap: 18 }}>
      <Card style={{ gap: 12 }}>
        <Text style={is.cardTitle}>Certificate batch</Text>
        <Text style={is.cardDesc}>
          Upload up to {MAX_BULK_DOCUMENTS} CSV or Excel (.xlsx) records. Processing is queued on the server and can be resumed later.
        </Text>
        <Button small variant="outline" icon="download-outline" label="Download CSV template" style={{ alignSelf: 'flex-start' }}
          loading={busyId === -1} disabled={busyId !== null || processing} onPress={() => void saveCsvTemplate()} />

        <Button variant="outline" icon="cloud-upload-outline" label={fileName || 'Choose a CSV or Excel (.xlsx) file'}
          disabled={processing || busyId !== null} onPress={() => void loadFile()} />
        <Text style={s.hint}>
          Required columns: studentName, issueDate{!template ? ', title, course' : ''}.
          {dynamicFields.length > 0 ? ` Template values use exact field names: ${dynamicFields.map(field => field.name).join(', ')}.` : ''}
        </Text>
        {error ? <Banner tone="error">{error}</Banner> : null}
      </Card>

      {rows.length > 0 ? (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="document-text-outline" size={20} color={H.brand} />
            <Text style={s.groupTitle}>{rows.length} rows · {validCount} valid · {rows.length - validCount} invalid</Text>
          </View>
          <View style={is.listCard}>
            {rows.map((row, index) => (
              <View key={row.line} style={[is.listRow, index === 0 && { borderTopWidth: 0 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[is.rowTitle, { flex: 1 }]}>Row {row.line}: {row.studentName || 'Unnamed student'}</Text>
                  <Text style={[s.rowState, { color: row.error || row.resultStatus === 'failed' ? H.red : row.resultStatus === 'issued' ? H.green : H.muted2 }]}>
                    {row.error ? 'Invalid' : row.resultStatus === 'issued' ? 'Created' : row.resultStatus ?? (processing ? 'Processing' : 'Ready')}
                  </Text>
                </View>
                {row.error ? <Text style={[is.rowSub, { color: H.red }]}>{row.error}</Text> : null}
                {row.resultCertificateId ? <Text style={is.rowMeta}>Certificate ID: {row.resultCertificateId}</Text> : null}
                {row.resultError ? <Text style={[is.rowMeta, { color: H.red }]}>{row.resultError}</Text> : null}
              </View>
            ))}
          </View>
          <View style={is.actions}>
            <Button label={processing ? `Processing ${progress}/${validCount}…` : 'Queue valid rows'} icon="layers-outline" loading={processing}
              disabled={!validCount || processing || !!summary} onPress={() => void queue()} />
            {processing ? <Button label="Stop tracking" variant="outline" onPress={stopTracking} /> : null}
            {!processing ? <Button label="Clear batch" variant="ghost" onPress={clear} /> : null}
          </View>
        </Card>
      ) : null}

      {currentJob ? (
        <Card style={{ gap: 10 }}>
          <Text style={is.cardTitle}>Import job #{currentJob.id}</Text>
          <Text style={s.hint}>
            {currentJob.status} · {currentJob.completedDocuments}/{currentJob.totalDocuments} processed · {currentJob.failedDocuments} failed
          </Text>
          {currentJob.documents.map(document => (
            <View key={document.id} style={is.listRow}>
              <Text style={is.rowTitle}>Row {document.rowNumber} · {document.status}</Text>
              {document.certificateId ? <Text style={is.rowMeta}>{document.certificateId}</Text> : null}
              {document.error ? <Text style={[is.rowSub, { color: H.red }]}>{document.error}</Text> : null}
            </View>
          ))}
          {currentJob.consolidation ? <ConsolidationDetails batch={currentJob.consolidation} /> : null}
        </Card>
      ) : null}

      <Card style={{ gap: 12 }}>
        <Text style={is.cardTitle}>Active import jobs</Text>
        {loading ? <ActivityIndicator color={H.brand} /> : activeJobs.length === 0 ? (
          <Text style={s.hint}>No active import jobs.</Text>
        ) : activeJobs.map(job => (
          <View key={job.id} style={[is.listRow, { gap: 8 }]}>
            <Text style={[is.rowTitle, { flex: 1 }]}>Job #{job.id} · {job.status}</Text>
            <Text style={is.rowMeta}>{job.completedDocuments}/{job.totalDocuments} processed</Text>
            <Button small variant="outline" label={processing ? 'Tracking…' : 'Resume'} disabled={processing || busyId !== null} onPress={() => void resume(job.id)} />
          </View>
        ))}
      </Card>

      <Card style={{ gap: 12 }}>
        <Text style={is.cardTitle}>Recent batches</Text>
        {loading ? <ActivityIndicator color={H.brand} /> : history.length === 0 ? (
          <Text style={s.hint}>No completed batches yet.</Text>
        ) : history.map(batch => (
          <View key={batch.jobId} style={[is.listRow, { gap: 8 }]}>
            <Text style={is.rowTitle}>Job #{batch.jobId} · {batch.batchStatus}</Text>
            <ConsolidationDetails batch={batch} />
            {batch.canDownload ? (
              <Button small variant="outline" label="Download consolidated PDF" loading={busyId === batch.jobId}
                disabled={busyId !== null || processing} onPress={() => void runConsolidationAction(
                  batch,
                  token => downloadAndShareConsolidatedBatchPdf(token, batch).then(() => undefined),
                )} />
            ) : null}
            {batch.canRetry ? (
              <Button small variant="outline" label="Retry PDF consolidation" loading={busyId === batch.jobId}
                disabled={busyId !== null || processing} onPress={() => void runConsolidationAction(
                  batch,
                  async token => { await retryBulkConsolidation(token, batch.jobId) },
                )} />
            ) : null}
          </View>
        ))}
        <Button small variant="ghost" label="Refresh jobs and history" loading={refreshing} disabled={refreshing || processing}
          onPress={() => void refresh()} />
      </Card>

      <Dialog
        visible={!!summary}
        onClose={() => setSummary(null)}
        title={failedRows === 0 && notSubmittedRows === 0 ? 'Bulk upload complete' : 'Bulk upload finished with issues'}
      >
        <View style={s.counts}>
          <Count label="Created" value={createdRows} color={H.green} />
          <Count label="Failed" value={failedRows} color={H.red} />
          <Count label="Not submitted" value={notSubmittedRows} color={H.muted} />
        </View>
        {(summary ?? []).map(row => (
          <View key={row.line} style={s.summaryRow}>
            <View style={{ flex: 1 }}>
              <Text style={is.rowTitle}>{row.studentName || `Certificate row ${row.line}`}</Text>
              <Text style={is.rowMeta}>{row.resultCertificateId ? `Certificate ID: ${row.resultCertificateId}` : row.error ?? row.resultError ?? 'No certificate was created.'}</Text>
            </View>
            <Text style={[s.rowState, { color: row.resultStatus === 'issued' ? H.green : H.red }]}>{row.resultStatus === 'issued' ? 'Created' : row.resultStatus ?? 'Not submitted'}</Text>
          </View>
        ))}
        <Button label="Return to bulk upload" onPress={() => setSummary(null)} />
      </Dialog>
    </View>
  )
}

function ConsolidationDetails({ batch }: { batch: BatchConsolidationSummary }) {
  return (
    <Text style={s.hint}>
      Consolidated PDF: {batch.consolidationStatus}
      {batch.error ? ` · ${batch.error}` : ''}
      {batch.filename ? ` · ${batch.filename}` : ''}
    </Text>
  )
}

function Count({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={s.count}>
      <Text style={[s.countValue, { color }]}>{value}</Text>
      <Text style={s.countLabel}>{label}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  hint: { fontSize: 12.5, color: H.muted2, lineHeight: 18 },
  error: { fontSize: 12, color: H.red, marginTop: 4 },
  groupTitle: { flexShrink: 1, fontSize: 14.5, fontWeight: '600', color: H.navy },
  preview: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 6, borderColor: H.blueBg, padding: 22, alignItems: 'center', gap: 6 },
  previewEyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 1.4, color: H.muted2, textTransform: 'uppercase' },
  previewTitle: { fontSize: 20, fontWeight: '800', color: H.navy, textAlign: 'center' },
  previewText: { fontSize: 13, color: H.muted, fontStyle: 'italic' },
  previewName: { fontSize: 22, fontWeight: '700', color: H.brand, textAlign: 'center' },
  previewCourse: { fontSize: 16, fontWeight: '600', color: H.navy, textAlign: 'center' },
  previewMeta: { fontSize: 12.5, color: H.muted },
  rowState: { fontSize: 12.5, fontWeight: '700', textTransform: 'capitalize' },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  count: { flexGrow: 1, flexBasis: 80, backgroundColor: H.softBlue, borderRadius: 12, padding: 12, alignItems: 'center' },
  countValue: { fontSize: 22, fontWeight: '800' },
  countLabel: { fontSize: 12, color: H.muted, marginTop: 2 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: H.divider },
})

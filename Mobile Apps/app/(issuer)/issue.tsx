import { useEffect, useRef, useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { useRouter } from 'expo-router'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Card, Checkbox, FieldLabel, HolderScreen, LinkButton, TextField, useToast } from '@/components/dashboard/ui'
import { CertStatusPill, PageHeader, SegmentedTabs, issuerStyles as is } from '@/components/issuer/ui'
import { templateHasQrCode, useIssuerStore } from '@/components/issuer/IssuerStore'
import {
  MAX_BULK_DOCUMENTS,
  MAX_BULK_FILE_BYTES,
  buildCsvTemplate,
  getDynamicTemplateFields,
  parseBulkRows,
  parseCsv,
  type BulkRow,
} from '@/components/issuer/bulkCsv'
import { CERTIFICATE_TYPES, MOCK_FAIL_KEYWORD, SAMPLE_BULK_CSV, todayIso, type CertificateTemplate } from '@/data/issuerMockData'

type Tab = 'single' | 'bulk'
const DATE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Website Issue Certificate: certificate design picker, then single issuance or bulk upload. */
export default function IssueCertificateScreen() {
  const { templates } = useIssuerStore()
  const [tab, setTab] = useState<Tab>('single')
  const [templateId, setTemplateId] = useState<number | ''>('')
  const usable = templates.filter(t => t.status === 'active' && templateHasQrCode(t))
  const template = usable.find(t => t.id === templateId)

  return (
    <HolderScreen>
      <PageHeader title="Issue Certificate" description="Generate a signed, verifiable certificate for a student" />
      <SegmentedTabs options={[{ value: 'single', label: 'Single issuance' }, { value: 'bulk', label: 'Bulk upload' }]} value={tab} onChange={setTab} />

      <Card style={{ gap: 8 }}>
        <SelectField<number>
          label="Certificate design"
          value={templateId}
          placeholder="Built-in certificate layout"
          options={usable.map(t => ({ value: t.id, label: t.templateName, description: `${t.pageSize} · ${t.orientation}` }))}
          onChange={setTemplateId}
        />
        {templateId !== '' ? <LinkButton label="Use the built-in layout instead" onPress={() => setTemplateId('')} /> : null}
        <Text style={s.hint}>
          {template
            ? 'Dynamic values are taken from this saved template. Static fields are filled in the Designer.'
            : 'Choose an active template or use the built-in layout.'}
        </Text>
      </Card>

      {tab === 'single' ? <SingleIssuance template={template} /> : <BulkUpload template={template} />}
    </HolderScreen>
  )
}

// ─── Single issuance ─────────────────────────────────────────────────────────

const emptyForm = () => ({
  title: '',
  certificateType: 'degree',
  studentName: '',
  email: '',
  institutionReference: '',
  certificateNumber: '',
  course: '',
  grade: '',
  issueDate: todayIso(),
  expiryDate: '',
})

function SingleIssuance({ template }: { template?: CertificateTemplate }) {
  const router = useRouter()
  const { certificates, issueCertificate, retryRegistration, queueInvitation, invitations } = useIssuerStore()
  const [form, setForm] = useState(emptyForm)
  const [values, setValues] = useState<Record<string, string>>({})
  const [attested, setAttested] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [resultId, setResultId] = useState<string | null>(null)
  const [invitationMessage, setInvitationMessage] = useState('')
  const [toast, showToast] = useToast()
  const dynamicFields = getDynamicTemplateFields(template)
  const result = certificates.find(c => c.certificateId === resultId)

  const set = (key: keyof ReturnType<typeof emptyForm>) => (value: string) => {
    setForm(current => ({ ...current, [key]: value }))
    setErrors(current => ({ ...current, [key]: '' }))
  }

  const validate = () => {
    const next: Record<string, string> = {}
    if (!form.studentName.trim()) next.studentName = 'Student name is required.'
    if (!template && !form.title.trim()) next.title = 'Certificate title is required.'
    if (!template && !form.course.trim()) next.course = 'Degree / course is required.'
    if (form.email.trim() && !EMAIL.test(form.email.trim())) next.email = 'Enter a valid email address.'
    if (form.email.trim() && !attested) next.attested = 'Confirm the email attestation to send claim invitations.'
    if (!DATE.test(form.issueDate)) next.issueDate = 'Use YYYY-MM-DD.'
    if (form.expiryDate && !DATE.test(form.expiryDate)) next.expiryDate = 'Use YYYY-MM-DD.'
    if (form.expiryDate && form.expiryDate < form.issueDate) next.expiryDate = 'Expiry date must be after the issue date.'
    for (const f of dynamicFields) if (!values[f.name]?.trim()) next[`tpl:${f.name}`] = `${f.name} is required.`
    setErrors(next)
    return Object.values(next).every(v => !v)
  }

  const submit = () => {
    if (busy || !validate()) return
    setBusy(true)
    setTimeout(() => {
      const id = issueCertificate({
        studentName: form.studentName.trim(),
        email: form.email.trim() || null,
        institutionReference: form.institutionReference.trim() || null,
        certificateNumber: form.certificateNumber.trim() || null,
        certificateType: form.certificateType,
        title: template?.templateName ?? form.title.trim(),
        course: template?.templateName ?? form.course.trim(),
        grade: form.grade.trim() || null,
        issueDate: form.issueDate,
        expiryDate: form.expiryDate || null,
        emailAttested: attested,
        templateId: template?.id ?? null,
      })
      setResultId(id)
      setInvitationMessage('')
      setBusy(false)
    }, 1400)
  }

  const reset = () => {
    setForm(emptyForm())
    setValues({})
    setAttested(false)
    setErrors({})
    setResultId(null)
    setInvitationMessage('')
  }

  if (result) {
    return (
      <View style={{ gap: 18 }}>
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={is.cardTitle}>{result.title}</Text>
              <Text style={is.mono} selectable>{result.certificateId}</Text>
            </View>
            <CertStatusPill status={result.status} />
          </View>
          {result.status === 'issued' ? <Banner tone="success">Blockchain registration confirmed.</Banner> : null}
          {result.status === 'registration_failed' ? <Banner tone="error">Registration failed. The private PDF is not available until confirmation.</Banner> : null}
          {result.status === 'pending_registration' ? <Banner tone="warning">Registration submitted. The certificate is not issued until confirmation.</Banner> : null}
          {invitationMessage ? <Banner tone="info">{invitationMessage}</Banner> : null}
          <View style={is.actions}>
            {result.status === 'issued' ? <Button label="Download PDF" icon="download-outline" variant="outline" onPress={() => showToast(`${result.certificateId}.pdf downloaded (demo)`)} /> : null}
            {result.status === 'issued' && form.email.trim() ? (
              <Button
                label={invitations.includes(result.certificateId) ? 'Invitation queued' : 'Send claim invitation'}
                icon="send-outline"
                disabled={invitations.includes(result.certificateId)}
                onPress={() => {
                  queueInvitation(result.certificateId)
                  setInvitationMessage('Claim invitation queued. Delivery status is available in the credential record.')
                }}
              />
            ) : null}
            {result.status === 'registration_failed' || result.status === 'pending_registration' ? (
              <Button label={busy ? 'Checking…' : 'Check / retry registration'} icon="refresh" loading={busy} onPress={() => {
                setBusy(true)
                setTimeout(() => { retryRegistration(result.certificateId); setBusy(false) }, 1000)
              }} />
            ) : null}
            <Button label="Issue another" variant="outline" icon="add" onPress={reset} />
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
            <TextField label="Certificate title" required value={form.title} onChangeText={set('title')} placeholder="Bachelor of Technology" error={errors.title} />
            <SelectField label="Certificate type" value={form.certificateType} options={CERTIFICATE_TYPES} onChange={set('certificateType')} />
          </>
        ) : null}
        <TextField label="Student name" required value={form.studentName} onChangeText={set('studentName')} placeholder="e.g. Aditi Rao" error={errors.studentName}
          hint={`Demo: a name containing "${MOCK_FAIL_KEYWORD}" fails blockchain registration so you can try the retry flow.`} />
        <TextField label="Recipient email" optional value={form.email} onChangeText={set('email')} placeholder="student@example.edu" keyboardType="email-address" autoCapitalize="none" error={errors.email} />
        {form.email.trim() ? (
          <View>
            <Checkbox checked={attested} onChange={value => { setAttested(value); setErrors(c => ({ ...c, attested: '' })) }}
              label="I verified this email address against institution-held records and authorize claim invitations to it." />
            {errors.attested ? <Text style={s.error}>{errors.attested}</Text> : null}
          </View>
        ) : null}
        <TextField label="Institution reference" optional value={form.institutionReference} onChangeText={set('institutionReference')} placeholder="STU-2026-041" />
        <TextField label="Certificate number" optional value={form.certificateNumber} onChangeText={set('certificateNumber')} placeholder="PCCOE/2026/0001" />
        {!template ? (
          <>
            <TextField label="Degree / course" required value={form.course} onChangeText={set('course')} placeholder="Computer Engineering" error={errors.course} />
            <TextField label="Grade / CGPA" optional value={form.grade} onChangeText={set('grade')} placeholder="8.5 CGPA" />
          </>
        ) : null}
        <TextField label="Issue date" required value={form.issueDate} onChangeText={set('issueDate')} placeholder="YYYY-MM-DD" error={errors.issueDate} />
        <TextField label="Expiry date" optional value={form.expiryDate} onChangeText={set('expiryDate')} placeholder="YYYY-MM-DD" error={errors.expiryDate} />

        {dynamicFields.length > 0 ? (
          <View style={{ gap: 14 }}>
            <Text style={s.groupTitle}>Template fields</Text>
            {dynamicFields.map(f => f.type === 'image' ? (
              <View key={f.id} style={{ gap: 6 }}>
                <FieldLabel required>{f.name}</FieldLabel>
                <Button small variant="outline" icon="image-outline" style={{ alignSelf: 'flex-start' }}
                  label={values[f.name] ? 'Change image' : 'Choose image'}
                  onPress={async () => {
                    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
                    if (!picked.canceled) {
                      setValues(c => ({ ...c, [f.name]: picked.assets[0].fileName ?? 'image.jpg' }))
                      setErrors(c => ({ ...c, [`tpl:${f.name}`]: '' }))
                    }
                  }} />
                {values[f.name] ? <Text style={s.hint}>{values[f.name]}</Text> : null}
                {errors[`tpl:${f.name}`] ? <Text style={s.error}>{errors[`tpl:${f.name}`]}</Text> : null}
              </View>
            ) : (
              <TextField key={f.id} label={f.name} required value={values[f.name] ?? ''} placeholder={f.type === 'date' ? 'YYYY-MM-DD' : undefined}
                error={errors[`tpl:${f.name}`]}
                onChangeText={value => { setValues(c => ({ ...c, [f.name]: value })); setErrors(c => ({ ...c, [`tpl:${f.name}`]: '' })) }} />
            ))}
          </View>
        ) : null}

        <Button label={busy ? 'Generating and registering…' : 'Review & issue'} icon="shield-checkmark-outline" loading={busy} onPress={submit} />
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

// ─── Bulk upload ─────────────────────────────────────────────────────────────

function BulkUpload({ template }: { template?: CertificateTemplate }) {
  const { issueCertificate, createBulkJob, finishBulkJob } = useIssuerStore()
  const [rows, setRows] = useState<BulkRow[]>([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [summary, setSummary] = useState<BulkRow[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const dynamicFields = getDynamicTemplateFields(template)
  const validCount = rows.filter(r => r.input).length

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const load = (text: string, name: string) => {
    try {
      setRows(parseBulkRows(parseCsv(text), template))
      setFileName(name)
      setError('')
    } catch (parseError) {
      setRows([])
      setError(parseError instanceof Error ? parseError.message : 'The spreadsheet could not be read.')
    }
  }

  const pickFile = async () => {
    setError('')
    const picked = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], copyToCacheDirectory: true })
    if (picked.canceled) return
    const file = picked.assets[0]
    if ((file.size ?? 0) > MAX_BULK_FILE_BYTES) return setError('Spreadsheet files must be smaller than 1 MB.')
    if (/\.xlsx$/i.test(file.name)) return setError('Excel workbooks are not supported in the mobile app yet. Save the first worksheet as CSV and upload that.')
    if (!/\.csv$/i.test(file.name)) return setError('Choose a CSV or Excel workbook (.xlsx) file.')
    try {
      const text = await (await fetch(file.uri)).text()
      load(text, file.name)
    } catch {
      setError('The spreadsheet could not be read.')
    }
  }

  const finish = (jobId: number, finalRows: BulkRow[]) => {
    const failed = finalRows.some(r => r.input && r.resultStatus !== 'created')
    finishBulkJob(jobId, failed ? 'completed_with_errors' : 'completed')
    setProcessing(false)
    setSummary(finalRows)
  }

  const queue = () => {
    if (!validCount || processing) return
    const jobId = createBulkJob()
    const work = rows.map(r => ({ ...r }))
    const targets = work.filter(r => r.input)
    let done = 0
    setProcessing(true)
    setProgress(0)
    const step = () => {
      const row = targets[done]
      if (!row?.input) return finish(jobId, work)
      const fails = row.input.studentName.toLowerCase().includes(MOCK_FAIL_KEYWORD)
      const certificateId = issueCertificate({
        studentName: row.input.studentName,
        email: row.input.recipientEmail,
        institutionReference: row.input.institutionReference,
        certificateNumber: row.input.certificateNumber,
        certificateType: row.input.certificateType,
        title: row.input.title,
        course: row.input.course,
        grade: row.input.grade,
        issueDate: row.input.issueDate,
        expiryDate: row.input.expiryDate,
        emailAttested: false,
        templateId: row.input.templateId ?? null,
        bulkJobId: jobId,
        failRegistration: fails,
      })
      row.resultCertificateId = certificateId
      row.resultStatus = fails ? 'failed' : 'created'
      row.resultError = fails ? 'Blockchain registration failed.' : undefined
      done += 1
      setProgress(done)
      setRows(work.map(r => ({ ...r })))
      timer.current = setTimeout(step, 450)
    }
    timer.current = setTimeout(step, 450)
    stopRef.current = () => finish(jobId, work)
  }

  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    stopRef.current?.()
  }

  const clear = () => {
    setRows([])
    setFileName('')
    setError('')
    setProgress(0)
  }

  const created = summary?.filter(r => r.resultStatus === 'created').length ?? 0
  const failed = summary?.filter(r => r.resultStatus === 'failed').length ?? 0
  const notSubmitted = summary?.filter(r => !r.resultStatus).length ?? 0

  return (
    <View style={{ gap: 18 }}>
      <Card style={{ gap: 12 }}>
        <Text style={is.cardTitle}>Certificate batch</Text>
        <Text style={is.cardDesc}>
          Upload up to {MAX_BULK_DOCUMENTS} records from a CSV file. Processing is queued durably on the server — you can safely close this page.
        </Text>
        <Button small variant="outline" icon="download-outline" label="Download CSV template" style={{ alignSelf: 'flex-start' }}
          onPress={() => void Share.share({ title: 'certifyvault-certificates.csv', message: buildCsvTemplate(template) })} />

        <Pressable onPress={() => void pickFile()} disabled={processing} accessibilityRole="button" style={({ pressed }) => [s.drop, pressed && { backgroundColor: H.softBlue }]}>
          <Ionicons name="cloud-upload-outline" size={30} color={H.brand} />
          <Text style={s.dropTitle}>{fileName || 'Choose a CSV or Excel (.xlsx) file'}</Text>
          <Text style={s.dropHint}>
            Required columns: studentName, issueDate{!template ? ', title, course' : ''}.
            {dynamicFields.length > 0
              ? ` Template values use exact field names: ${dynamicFields.map(f => f.name).join(', ')}.`
              : ' Add template-specific columns when using a template.'}
          </Text>
        </Pressable>
        <LinkButton label="Load sample batch (demo)" onPress={() => load(SAMPLE_BULK_CSV, 'sample-batch.csv')} />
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
                  <Text style={[s.rowState, { color: row.error || row.resultStatus === 'failed' ? H.red : row.resultStatus === 'created' ? H.green : H.muted2 }]}>
                    {row.error ? 'Invalid' : row.resultStatus === 'created' ? 'Created' : row.resultStatus === 'failed' ? 'Failed' : processing ? 'Waiting…' : 'Ready'}
                  </Text>
                </View>
                {row.error ? <Text style={[is.rowSub, { color: H.red }]}>{row.error}</Text> : null}
                {row.resultCertificateId ? <Text style={is.rowMeta}>Certificate ID: {row.resultCertificateId}</Text> : null}
                {row.resultError ? <Text style={[is.rowMeta, { color: H.red }]}>{row.resultError}</Text> : null}
              </View>
            ))}
          </View>
          {processing ? <Text style={s.hint}>The job continues on the server even if you close this page.</Text> : null}
          <View style={is.actions}>
            <Button label={processing ? `Processing ${progress}/${validCount}…` : 'Queue valid rows'} icon="layers-outline" loading={processing} disabled={!validCount || processing || !!summary} onPress={queue} />
            {processing ? <Button label="Stop tracking" variant="outline" onPress={stop} /> : null}
            {!processing ? <Button label="Clear batch" variant="ghost" onPress={clear} /> : null}
          </View>
        </Card>
      ) : null}

      <Dialog
        visible={!!summary}
        onClose={() => { setSummary(null); clear() }}
        title={failed === 0 && notSubmitted === 0 ? 'Bulk upload complete' : 'Bulk upload finished with issues'}
      >
        <View style={s.counts}>
          <Count label="Created" value={created} color={H.green} />
          <Count label="Failed" value={failed} color={H.red} />
          <Count label="Not submitted" value={notSubmitted} color={H.muted} />
        </View>
        {(summary ?? []).map(row => (
          <View key={row.line} style={s.summaryRow}>
            <View style={{ flex: 1 }}>
              <Text style={is.rowTitle}>{row.studentName || `Certificate row ${row.line}`}</Text>
              <Text style={is.rowMeta}>{row.resultCertificateId ? `Certificate ID: ${row.resultCertificateId}` : row.error ?? row.resultError ?? 'No certificate was created.'}</Text>
            </View>
            <Text style={[s.rowState, { color: row.resultStatus === 'created' ? H.green : H.red }]}>{row.resultStatus === 'created' ? 'Created' : 'Failed'}</Text>
          </View>
        ))}
        <Button label="Return to bulk upload" onPress={() => { setSummary(null); clear() }} />
      </Dialog>
    </View>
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
  drop: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: H.outlineBorder, borderRadius: 14, padding: 20, alignItems: 'center', gap: 8, backgroundColor: H.softBlue3 },
  dropTitle: { fontSize: 14, fontWeight: '600', color: H.navy, textAlign: 'center' },
  dropHint: { fontSize: 12, color: H.muted, textAlign: 'center', lineHeight: 17 },
  rowState: { fontSize: 12.5, fontWeight: '700' },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  count: { flexGrow: 1, flexBasis: 80, backgroundColor: H.softBlue, borderRadius: 12, padding: 12, alignItems: 'center' },
  countValue: { fontSize: 22, fontWeight: '800' },
  countLabel: { fontSize: 12, color: H.muted, marginTop: 2 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: H.divider },
})

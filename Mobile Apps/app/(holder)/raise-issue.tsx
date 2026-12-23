import { useRef, useState } from 'react'
import { StyleSheet, Text, View, type ScrollViewInstance } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import * as DocumentPicker from 'expo-document-picker'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, FieldLabel, HolderScreen, PageTitle, StatusPill, TextField, type Tone } from '@/components/dashboard/ui'
import {
  INITIAL_RAISED_ISSUES,
  RAISE_ISSUE_CERTIFICATES,
  RAISE_ISSUE_TYPES,
  type RaiseIssueType,
  type RaisedIssue,
  type RaisedIssueStatus,
} from '@/data/holderMockData'

const statusTone: Record<RaisedIssueStatus, Tone> = {
  Pending: 'amber',
  'In review': 'blue',
  Resolved: 'green',
  Rejected: 'red',
}

const MAX_FILE_BYTES = 10 * 1024 * 1024

function formatToday() {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date())
}

export default function RaiseIssue() {
  const scrollRef = useRef<ScrollViewInstance>(null)
  const [selectedId, setSelectedId] = useState('')
  const [issueType, setIssueType] = useState<RaiseIssueType | ''>('')
  const [description, setDescription] = useState('')
  const [fileName, setFileName] = useState('')
  const [fileError, setFileError] = useState('')
  const [issues, setIssues] = useState<RaisedIssue[]>(INITIAL_RAISED_ISSUES)
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const selected = RAISE_ISSUE_CERTIFICATES.find(item => item.id === selectedId)
  const canSubmit = !!selected && !!issueType && !!description.trim() && !submitting

  const pickFile = async () => {
    setFileError('')
    const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true, multiple: false })
    if (result.canceled) return
    const asset = result.assets[0]
    if (asset.size && asset.size > MAX_FILE_BYTES) {
      setFileError('The file is larger than 10 MB. Choose a smaller PDF or image.')
      return
    }
    setFileName(asset.name)
  }

  const submit = () => {
    if (!selected || !issueType || !description.trim()) return
    setSubmitting(true)
    setTimeout(() => {
      setIssues(current => [{ id: `issue-${Date.now()}`, certificateName: selected.title, issueType, date: formatToday(), status: 'Pending' }, ...current])
      setSuccess(`Your issue was submitted to ${selected.issuer}. The issuer can now review your report.`)
      setSelectedId('')
      setIssueType('')
      setDescription('')
      setFileName('')
      setSubmitting(false)
      scrollRef.current?.scrollTo({ y: 0, animated: true })
    }, 600)
  }

  return (
    <HolderScreen scrollRef={scrollRef}>
      <PageTitle size={25} title="Raise an issue" subtitle="Found a mistake in your certificate? Report it to the issuer." />

      {success ? <Banner tone="success">{success}</Banner> : null}

      <View style={s.card}>
        <Text style={s.cardTitle}>Select certificate</Text>
        <Text style={s.cardDesc}>Choose the certificate that needs a correction.</Text>
        <View style={{ gap: 10, marginTop: 18 }}>
          {RAISE_ISSUE_CERTIFICATES.map(certificate => {
            const isSelected = selectedId === certificate.id
            return (
              <Pressable
                key={certificate.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                onPress={() => { setSelectedId(certificate.id); setSuccess('') }}
                style={({ pressed }) => [s.option, isSelected && s.optionSelected, pressed && !isSelected && { backgroundColor: H.softBlue2 }]}
              >
                <View style={s.optionIcon}><Text style={{ fontSize: 19 }}>{certificate.icon}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.optionTitle}>{certificate.title}</Text>
                  <Text style={s.optionIssuer}>{certificate.issuer}</Text>
                  <View style={s.optionDate}>
                    <Ionicons name="calendar-outline" size={13} color={H.muted2} />
                    <Text style={s.optionDateText}>Issued {certificate.issueDate}</Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 10 }}>
                  <StatusPill label={certificate.status} tone={certificate.status === 'Revoked' ? 'red' : 'green'} />
                  <View style={[s.radio, isSelected && s.radioOn]}>
                    {isSelected ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
                  </View>
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>Issue details</Text>
        <Text style={s.cardDesc}>Tell the issuer what needs to be corrected.</Text>
        <View style={{ gap: 20, marginTop: 18 }}>
          <SelectField
            label="Issue type"
            value={issueType}
            placeholder="Select an issue type"
            onChange={value => { setIssueType(value); setSuccess('') }}
            options={RAISE_ISSUE_TYPES.map(type => ({ value: type, label: type }))}
          />
          <View>
            <TextField
              label="Description"
              required
              multiline
              maxLength={500}
              value={description}
              onChangeText={value => { setDescription(value); setSuccess('') }}
              placeholder="Describe the mistake and the correction needed..."
            />
            <Text style={s.counter}>{description.length}/500</Text>
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel optional>Supporting document</FieldLabel>
            <Pressable accessibilityRole="button" accessibilityLabel="Upload a supporting PDF or image" onPress={() => void pickFile()} style={({ pressed }) => [s.upload, pressed && { backgroundColor: H.softBlue }]}>
              <Ionicons name="cloud-upload-outline" size={17} color={H.brand} />
              <Text style={s.uploadText} numberOfLines={1}>{fileName || 'Upload a PDF or image'}</Text>
              {fileName ? (
                <Pressable onPress={() => setFileName('')} accessibilityRole="button" accessibilityLabel="Remove file" hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={H.muted2} />
                </Pressable>
              ) : null}
            </Pressable>
            {fileError ? <Text style={s.fileError}>{fileError}</Text> : <Text style={s.hint}>PDF or image file. It will be shared with the issuer for review.</Text>}
          </View>
        </View>
        <Button label="Submit to issuer" icon="send-outline" loading={submitting} disabled={!canSubmit} onPress={submit} style={{ marginTop: 24 }} />
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>My raised issues</Text>
        <Text style={s.cardDesc}>Review the status of your certificate correction requests.</Text>
        {issues.length === 0 ? (
          <View style={s.emptyIssues}><Text style={s.hint}>You haven&apos;t raised any issues yet.</Text></View>
        ) : (
          <View style={{ marginTop: 18 }}>
            {issues.map((issue, index) => (
              <View key={issue.id} style={[s.issueRow, index > 0 && { borderTopWidth: 1, borderTopColor: H.divider, paddingTop: 16 }, index < issues.length - 1 && { paddingBottom: 16 }]}>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                  <View style={s.issueIcon}><Ionicons name="document-text-outline" size={16} color={H.brand} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.issueTitle}>{issue.certificateName}</Text>
                    <Text style={s.issueMeta}>{issue.issueType}<Text style={{ color: '#C2C9DC' }}>  ·  </Text>{issue.date}</Text>
                  </View>
                </View>
                <View style={{ marginTop: 10, marginLeft: 48 }}><StatusPill label={issue.status} tone={statusTone[issue.status]} /></View>
              </View>
            ))}
          </View>
        )}
      </View>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, padding: 20, ...cardShadow },
  cardTitle: { fontSize: 16, fontWeight: '600', color: H.navy },
  cardDesc: { marginTop: 4, fontSize: 14, color: H.muted, lineHeight: 19 },
  option: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF' },
  optionSelected: { borderColor: H.brand, backgroundColor: H.softBlue, borderWidth: 1.5 },
  optionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: H.blueBg, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { fontSize: 14, fontWeight: '600', color: H.navy },
  optionIssuer: { marginTop: 3, fontSize: 12, color: H.muted },
  optionDate: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 7 },
  optionDateText: { fontSize: 12, color: H.muted2 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: '#C9D3E8', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: H.brand, borderColor: H.brand },
  counter: { marginTop: 4, textAlign: 'right', fontSize: 12, color: H.muted2 },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#C9D7F2', backgroundColor: H.softBlue2, paddingHorizontal: 16, paddingVertical: 14 },
  uploadText: { flex: 1, fontSize: 14, color: H.text2 },
  hint: { fontSize: 12, color: H.muted2, lineHeight: 17 },
  fileError: { fontSize: 12, color: H.red },
  emptyIssues: { marginTop: 18, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: H.outlineBorder, paddingVertical: 30, alignItems: 'center' },
  issueRow: {},
  issueIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: H.blueBg, alignItems: 'center', justifyContent: 'center' },
  issueTitle: { fontSize: 14, fontWeight: '500', color: H.navy },
  issueMeta: { marginTop: 4, fontSize: 12, color: H.muted },
})

import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import * as DocumentPicker from 'expo-document-picker'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, Card, Checkbox, EmptyState, HolderScreen, LinkButton, StatusPill, useToast, type IconName } from '@/components/dashboard/ui'
import { IconButton, issuerStyles as is } from '@/components/issuer/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'
import type { CertificateTemplate, TemplateField, TemplateFieldType } from '@/data/issuerMockData'

const FIELD_TYPES: { type: TemplateFieldType; label: string; icon: IconName }[] = [
  { type: 'text', label: 'Text', icon: 'text-outline' },
  { type: 'date', label: 'Date', icon: 'calendar-outline' },
  { type: 'image', label: 'Image', icon: 'image-outline' },
  { type: 'qrcode', label: 'QR code', icon: 'qr-code-outline' },
]
/** Next unused numeric suffix for a field id (ids look like `f7`). */
const nextFieldNumber = (fields: TemplateField[]) => 1 + fields.reduce((max, f) => Math.max(max, Number(f.id.replace(/\D/g, '')) || 0), 0)
const typeIcon = (type: TemplateFieldType) => FIELD_TYPES.find(f => f.type === type)?.icon ?? 'text-outline'

/**
 * Website TemplateEditor. The pdfme drag-and-drop Designer is web-only, so
 * on mobile the designer is a field list (add, rename, set static content,
 * remove); base PDF, schema fields, preview and save match the website.
 */
export default function TemplateEditor() {
  const router = useRouter()
  const { id, preview } = useLocalSearchParams<{ id?: string; preview?: string }>()
  const { templates, saveTemplate } = useIssuerStore()
  const template = templates.find(t => String(t.id) === id)

  const [draftFor, setDraftFor] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState<CertificateTemplate | null>(null)
  const [savedStatus, setSavedStatus] = useState<'Saved' | 'Unsaved changes' | 'Saving...'>('Saved')
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [toast, showToast] = useToast()

  // Load the template into a local draft whenever the route points at another one.
  const routeKey = `${id}:${preview ?? ''}`
  if (template && draftFor !== routeKey) {
    setDraftFor(routeKey)
    setDraft({ ...template, fields: template.fields.map(f => ({ ...f })) })
    setSavedStatus('Saved')
    setNotice('')
    setPreviewOpen(preview === '1')
  }

  const back = () => router.navigate('/(issuer)/templates')

  if (!template || !draft) {
    return (
      <HolderScreen>
        <LinkButton label="← Back to templates" onPress={back} underline={false} />
        <EmptyState>Template could not be found.</EmptyState>
      </HolderScreen>
    )
  }

  const change = (next: Partial<CertificateTemplate>) => {
    setDraft(current => (current ? { ...current, ...next } : current))
    setSavedStatus('Unsaved changes')
    setNotice('')
  }
  const updateField = (fieldId: string, patch: Partial<TemplateField>) => change({ fields: draft.fields.map(f => (f.id === fieldId ? { ...f, ...patch } : f)) })
  const addField = (type: TemplateFieldType) => {
    const count = draft.fields.filter(f => f.type === type).length + 1
    const name = type === 'qrcode' ? (count > 1 ? `verificationQr${count}` : 'verificationQr') : `${type}Field${count}`
    change({ fields: [...draft.fields, { id: `f${nextFieldNumber(draft.fields)}`, name, type, readOnly: type === 'qrcode', content: '' }] })
  }

  const pickBasePdf = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: false })
    if (picked.canceled) return
    change({ basePdfName: picked.assets[0].name })
  }

  const save = () => {
    const names = draft.fields.map(f => f.name.trim())
    if (names.some(n => !n)) return showToast('Every field needs a name.')
    if (new Set(names).size !== names.length) return showToast('Field names must be unique.')
    setSavedStatus('Saving...')
    setTimeout(() => {
      saveTemplate({ ...draft, fields: draft.fields.map(f => ({ ...f, name: f.name.trim() })) })
      setSavedStatus('Saved')
      setNotice('Template saved')
    }, 700)
  }

  const hasQr = draft.fields.some(f => f.type === 'qrcode')

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <LinkButton label="← Back to templates" onPress={back} underline={false} />
        <View style={{ gap: 6 }}>
          <Text style={s.title}>{draft.templateName}</Text>
          <Text style={s.sub}>Add a QR code element in the designer before activating; it is populated automatically during issuance.</Text>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <StatusPill label={savedStatus} tone={savedStatus === 'Saved' ? 'green' : 'amber'} />
            <Text style={[s.sub, { flexShrink: 1 }]}>{draft.pageSize} · {draft.orientation} · {draft.pageWidth}×{draft.pageHeight} pt</Text>
          </View>
        </View>

        <View style={is.actions}>
          <Button small variant="outline" icon="cloud-upload-outline" label="Base PDF" onPress={() => void pickBasePdf()} />
          <Button small variant="outline" label="Schema fields" onPress={() => setFieldsOpen(true)} />
          <Button small variant="outline" icon="eye-outline" label="Preview" onPress={() => setPreviewOpen(true)} />
          <Button small icon="save-outline" label={savedStatus === 'Saving...' ? 'Saving…' : 'Save'} loading={savedStatus === 'Saving...'} onPress={save} />
        </View>
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {!hasQr ? <Banner tone="warning">This template has no QR code element, so it cannot be activated yet.</Banner> : null}

        <Card style={{ gap: 12 }}>
          <Text style={is.cardTitle}>Designer</Text>
          <Text style={is.cardDesc}>Base PDF: {draft.basePdfName ?? 'none (blank page)'}</Text>
          <View style={is.actions}>
            {FIELD_TYPES.map(f => <Button key={f.type} small variant="outline" icon={f.icon} label={`Add ${f.label}`} onPress={() => addField(f.type)} />)}
          </View>
          {draft.fields.length === 0 ? <EmptyState>Add fields in the Designer first.</EmptyState> : draft.fields.map(f => (
            <View key={f.id} style={s.field}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name={typeIcon(f.type)} size={18} color={H.brand} />
                <TextInput value={f.name} onChangeText={name => updateField(f.id, { name })} style={s.fieldName} autoCapitalize="none" accessibilityLabel="Field name" />
                <IconButton icon="trash-outline" label={`Remove ${f.name}`} color={H.red} onPress={() => change({ fields: draft.fields.filter(x => x.id !== f.id) })} />
              </View>
              {f.type === 'qrcode'
                ? <Text style={s.fieldMeta}>System-filled QR</Text>
                : <Text style={s.fieldMeta}>{f.readOnly ? 'Static' : 'Dynamic'} · {f.type}</Text>}
              {f.readOnly && f.type !== 'qrcode' ? (
                <TextInput value={f.content} onChangeText={content => updateField(f.id, { content })} placeholder="Static content" placeholderTextColor={H.muted3} style={s.fieldContent} />
              ) : null}
            </View>
          ))}
        </Card>
      </HolderScreen>

      <Dialog visible={fieldsOpen} onClose={() => setFieldsOpen(false)} title="Schema fields" subtitle="Choose whether each field is static or collected from the issuer during issuance. QR codes are always filled automatically.">
        {draft.fields.length === 0 ? <Text style={s.sub}>Add fields in the Designer first.</Text> : draft.fields.map(f => (
          <View key={f.id} style={s.schemaRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.schemaName}>{f.name}</Text>
              <Text style={s.fieldMeta}>{f.type}</Text>
            </View>
            {f.type === 'qrcode'
              ? <Text style={s.fieldMeta}>System-filled QR</Text>
              : <View style={{ minWidth: 120, flexShrink: 1 }}><Checkbox checked={f.readOnly} onChange={readOnly => updateField(f.id, { readOnly })} label={f.readOnly ? 'Static' : 'Dynamic'} /></View>}
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={s.sub}>{savedStatus}</Text>
          <Button label="Done" onPress={() => setFieldsOpen(false)} />
        </View>
      </Dialog>

      <Dialog visible={previewOpen} onClose={() => setPreviewOpen(false)} title="Certificate preview" subtitle="Sample values are shown for dynamic fields.">
        <View style={[s.previewPage, { aspectRatio: draft.pageWidth / draft.pageHeight }]}>
          {draft.basePdfName ? <Text style={s.previewBase}>{draft.basePdfName}</Text> : null}
          {draft.fields.map(f => (
            <View key={f.id} style={s.previewField}>
              {f.type === 'qrcode' ? <Ionicons name="qr-code" size={34} color={H.navy} />
                : f.type === 'image' ? <Ionicons name="image-outline" size={22} color={H.muted3} />
                : <Text style={s.previewText} numberOfLines={1}>{f.readOnly ? f.content || f.name : `‹${f.name}›`}</Text>}
            </View>
          ))}
        </View>
      </Dialog>
      {toast}
    </View>
  )
}

const s = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '700', color: H.navy },
  sub: { fontSize: 13, color: H.muted, lineHeight: 18 },
  field: { borderWidth: 1, borderColor: H.inputBorder, borderRadius: 12, padding: 12, gap: 6 },
  fieldName: { flex: 1, fontSize: 14, fontWeight: '600', color: H.navy, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: H.divider },
  fieldMeta: { fontSize: 12, color: H.muted2, textTransform: 'capitalize' },
  fieldContent: { fontSize: 13.5, color: H.navy, borderWidth: 1, borderColor: H.inputBorder, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  schemaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: H.divider },
  schemaName: { fontSize: 14, fontWeight: '600', color: H.navy },
  previewPage: { width: '100%', maxHeight: 420, alignSelf: 'center', backgroundColor: '#FFFFFF', borderWidth: 6, borderColor: H.blueBg, borderRadius: 6, padding: 14, alignItems: 'center', justifyContent: 'space-evenly' },
  previewBase: { position: 'absolute', top: 4, left: 6, fontSize: 9, color: H.muted4 },
  previewField: { alignItems: 'center' },
  previewText: { fontSize: 13, color: H.navy, fontWeight: '500' },
})

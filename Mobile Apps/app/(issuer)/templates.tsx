import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import * as DocumentPicker from 'expo-document-picker'
import { Ionicons } from '@expo/vector-icons'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { ConfirmModal, Dialog, SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, EmptyState, FieldLabel, HolderScreen, StatusPill, TextField, type Tone } from '@/components/dashboard/ui'
import { IconButton, PageHeader, SearchBar } from '@/components/issuer/ui'
import { templateHasQrCode, useIssuerStore } from '@/components/issuer/IssuerStore'
import type { CertificateTemplate } from '@/data/issuerMockData'

const PAGE_SIZES: Record<'A4' | 'A3' | 'LETTER', [number, number]> = { A4: [595, 842], A3: [842, 1191], LETTER: [612, 792] }
const statusTone: Record<CertificateTemplate['status'], Tone> = { active: 'green', draft: 'amber', archived: 'gray' }

const emptyForm = { templateName: '', pageSize: 'A4' as CertificateTemplate['pageSize'], orientation: 'portrait' as CertificateTemplate['orientation'], pageWidth: '595', pageHeight: '842', description: '' }

/** Website Templates: search, template cards with actions, create modal and delete confirmation. */
export default function Templates() {
  const router = useRouter()
  const { templates, createTemplate, duplicateTemplate, deleteTemplate, setTemplateStatus } = useIssuerStore()
  const [search, setSearch] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [pdfName, setPdfName] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<number | null>(null)

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return templates.filter(t => !q || t.templateName.toLowerCase().includes(q) || (t.description ?? '').toLowerCase().includes(q))
  }, [search, templates])

  const openEditor = (id: number, preview = false) => router.push({ pathname: '/(issuer)/template-editor', params: { id: String(id), ...(preview ? { preview: '1' } : {}) } })

  const pickPdf = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: false })
    if (picked.canceled) return
    const file = picked.assets[0]
    if ((file.size ?? 0) > 10 * 1024 * 1024) return setError('Choose a PDF smaller than 10 MB.')
    setError('')
    setPdfName(file.name)
  }

  const create = () => {
    if (!form.templateName.trim()) return setError('Template name is required.')
    const [w, h] = form.pageSize === 'CUSTOM'
      ? [Number(form.pageWidth), Number(form.pageHeight)]
      : PAGE_SIZES[form.pageSize]
    if (!(w > 0 && h > 0)) return setError('Enter a page width and height in points.')
    const landscape = form.orientation === 'landscape'
    setSaving(true)
    setTimeout(() => {
      const id = createTemplate({
        templateName: form.templateName.trim(),
        description: form.description.trim() || null,
        documentType: 'degree_certificate',
        pageSize: form.pageSize,
        orientation: form.orientation,
        pageWidth: form.pageSize === 'CUSTOM' ? w : landscape ? Math.max(w, h) : Math.min(w, h),
        pageHeight: form.pageSize === 'CUSTOM' ? h : landscape ? Math.min(w, h) : Math.max(w, h),
        basePdfName: pdfName,
      })
      setSaving(false)
      setSetupOpen(false)
      setForm(emptyForm)
      setPdfName(null)
      openEditor(id)
    }, 700)
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageHeader title="Templates" description="Create and manage certificate templates" action={{ label: 'Create Template', icon: 'add', onPress: () => { setError(''); setSetupOpen(true) } }} />
        <SearchBar value={search} onChangeText={setSearch} placeholder="Search templates" />

        {visible.length === 0 ? <EmptyState>No templates found</EmptyState> : visible.map(t => {
          const hasQr = templateHasQrCode(t)
          const ratio = Math.max(0.55, Math.min(1.6, t.pageWidth / t.pageHeight))
          return (
            <View key={t.id} style={s.card}>
              <View style={s.previewArea}>
                <View style={[s.page, { aspectRatio: ratio }]}>
                  <Ionicons name="document-text-outline" size={26} color={H.muted4} />
                  {hasQr ? <Ionicons name="qr-code-outline" size={16} color={H.muted3} style={s.pageQr} /> : null}
                </View>
              </View>
              <View style={{ padding: 16, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={s.name} numberOfLines={1}>{t.templateName}</Text>
                  <StatusPill label={t.status} tone={statusTone[t.status]} />
                </View>
                <Text style={s.meta}>{t.pageSize} · {t.orientation}</Text>
                {t.status !== 'active' && !hasQr ? <Text style={s.warn}>Add a QR code element to activate.</Text> : null}
                <View style={s.actions}>
                  <IconButton icon="create-outline" label="Edit" onPress={() => openEditor(t.id)} />
                  <IconButton icon="eye-outline" label="Preview" onPress={() => openEditor(t.id, true)} />
                  <IconButton icon="copy-outline" label="Duplicate" onPress={() => duplicateTemplate(t.id)} />
                  <Button
                    small
                    variant={t.status === 'active' ? 'outline' : 'primary'}
                    label={t.status === 'active' ? 'Off' : 'On'}
                    icon="power"
                    disabled={t.status !== 'active' && !hasQr}
                    onPress={() => setTemplateStatus(t.id, t.status === 'active' ? 'draft' : 'active')}
                  />
                  <IconButton icon="trash-outline" label="Delete" color={H.red} onPress={() => setDeleteId(t.id)} />
                </View>
              </View>
            </View>
          )
        })}
      </HolderScreen>

      <Dialog visible={setupOpen} onClose={() => !saving && setSetupOpen(false)} title="Create Template">
        <TextField label="Template Name" required value={form.templateName} onChangeText={v => setForm(f => ({ ...f, templateName: v }))} placeholder="Degree Certificate 2026" />
        <View style={{ gap: 6 }}>
          <FieldLabel optional>Fillable PDF</FieldLabel>
          <Button small variant="outline" icon="cloud-upload-outline" label={pdfName ?? 'Choose PDF'} style={{ alignSelf: 'flex-start' }} onPress={() => void pickPdf()} />
          <Text style={s.hint}>
            Upload a PDF with interactive form fields to extract them and use the PDF as the design background. You can also skip this and add a base PDF or design fields later. Scanned blanks and printed labels are not extracted.
          </Text>
        </View>
        <SelectField label="Page Size" value={form.pageSize} options={['A4', 'A3', 'LETTER', 'CUSTOM'].map(v => ({ value: v as CertificateTemplate['pageSize'], label: v }))} onChange={v => setForm(f => ({ ...f, pageSize: v }))} />
        <SelectField label="Orientation" value={form.orientation} options={[{ value: 'portrait' as const, label: 'Portrait' }, { value: 'landscape' as const, label: 'Landscape' }]} onChange={v => setForm(f => ({ ...f, orientation: v }))} />
        {form.pageSize === 'CUSTOM' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><TextField label="Width (pt)" keyboardType="numeric" value={form.pageWidth} onChangeText={v => setForm(f => ({ ...f, pageWidth: v }))} /></View>
            <View style={{ flex: 1 }}><TextField label="Height (pt)" keyboardType="numeric" value={form.pageHeight} onChangeText={v => setForm(f => ({ ...f, pageHeight: v }))} /></View>
          </View>
        ) : null}
        <TextField label="Description" multiline value={form.description} onChangeText={v => setForm(f => ({ ...f, description: v }))} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label="Cancel" variant="outline" disabled={saving} onPress={() => setSetupOpen(false)} style={{ flex: 1 }} />
          <Button label={saving ? 'Creating...' : 'Open Designer'} loading={saving} onPress={create} style={{ flex: 1 }} />
        </View>
      </Dialog>

      <ConfirmModal
        visible={deleteId !== null}
        title="Delete template?"
        message="This template will be removed. Certificates already issued from it are not affected."
        confirmLabel="Delete"
        onCancel={() => setDeleteId(null)}
        onConfirm={() => { if (deleteId !== null) deleteTemplate(deleteId); setDeleteId(null) }}
      />
    </View>
  )
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, overflow: 'hidden', ...cardShadow },
  previewArea: { height: 140, backgroundColor: H.softBlue, alignItems: 'center', justifyContent: 'center', padding: 14 },
  page: { height: '100%', backgroundColor: '#FFFFFF', borderRadius: 4, borderWidth: 1, borderColor: H.border, alignItems: 'center', justifyContent: 'center' },
  pageQr: { position: 'absolute', right: 6, bottom: 6 },
  name: { flexShrink: 1, fontSize: 15.5, fontWeight: '600', color: H.navy },
  meta: { fontSize: 12.5, color: H.muted2 },
  warn: { fontSize: 12.5, color: H.amber },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 },
  hint: { fontSize: 12, color: H.muted2, lineHeight: 17 },
})

import { useMemo, useState } from 'react'
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { Banner, Button, EmptyState, HolderScreen, StatusPill, type Tone } from '@/components/dashboard/ui'
import { PageHeader, SearchBar } from '@/components/issuer/ui'
import { getDynamicTemplateFields } from '@/components/issuer/bulkCsv'
import { listCertificateTemplates, templateHasQrCode } from '@/lib/api/templates'
import { useApiQuery } from '@/lib/api/useApiQuery'

const statusTone: Record<'active' | 'draft' | 'archived', Tone> = {
  active: 'green',
  draft: 'amber',
  archived: 'gray',
}

export default function Templates() {
  const [search, setSearch] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const { data, loading, error, reload } = useApiQuery(listCertificateTemplates, 'Unable to load templates.')
  const templates = data ?? []
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return templates.filter(template =>
      !query ||
      template.templateName.toLowerCase().includes(query) ||
      (template.description ?? '').toLowerCase().includes(query),
    )
  }, [search, templates])

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <PageHeader title="Templates" description="View certificate templates from your institution" />
      <Banner tone="info">Create and edit templates on the website. Templates are read-only in the app.</Banner>
      <SearchBar value={search} onChangeText={setSearch} placeholder="Search templates" />

      {error ? (
        <View style={{ gap: 8 }}>
          <Banner tone="error">{error}</Banner>
          <Button small variant="outline" label="Retry loading templates" onPress={() => void reload()} />
        </View>
      ) : null}
      {loading && !data ? <ActivityIndicator color={H.brand} /> : null}
      {!loading && !error && visible.length === 0 ? (
        <EmptyState>{search.trim() ? 'No matching templates found.' : 'No templates have been created yet.'}</EmptyState>
      ) : null}
      {visible.map(template => {
        const fields = getDynamicTemplateFields(template)
        const hasQr = templateHasQrCode(template)
        const ratio = Math.max(0.55, Math.min(1.6, template.pageWidth / template.pageHeight))
        return (
          <View key={template.id} style={s.card}>
            <View style={s.previewArea}>
              <View style={[s.page, { aspectRatio: ratio }]}>
                <Ionicons name="document-text-outline" size={26} color={H.muted4} />
                {hasQr ? <Ionicons name="qr-code-outline" size={16} color={H.muted3} style={s.pageQr} /> : null}
              </View>
            </View>
            <View style={{ padding: 16, gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={s.name} numberOfLines={2}>{template.templateName}</Text>
                <StatusPill label={template.status} tone={statusTone[template.status]} />
              </View>
              <Text style={s.meta}>{template.pageSize} · {template.orientation} · v{template.version?.versionNumber ?? '—'}</Text>
              {template.description ? <Text style={s.meta}>{template.description}</Text> : null}
              {!hasQr ? <Text style={s.warn}>No QR code element is saved in this template.</Text> : null}
              <View style={s.fields}>
                <Text style={s.fieldsTitle}>Issuer-entered fields</Text>
                {fields.length > 0
                  ? fields.map(field => (
                      <Text key={field.name} style={s.meta}>
                        {field.name} · {field.type}{field.required ? ' · required' : ''}
                      </Text>
                    ))
                  : <Text style={s.meta}>No dynamic fields</Text>}
              </View>
            </View>
          </View>
        )
      })}
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, overflow: 'hidden', ...cardShadow },
  previewArea: { height: 140, backgroundColor: H.softBlue, alignItems: 'center', justifyContent: 'center', padding: 14 },
  page: { height: '100%', backgroundColor: '#FFFFFF', borderRadius: 4, borderWidth: 1, borderColor: H.border, alignItems: 'center', justifyContent: 'center' },
  pageQr: { position: 'absolute', right: 6, bottom: 6 },
  name: { flex: 1, fontSize: 15.5, fontWeight: '600', color: H.navy },
  meta: { fontSize: 12.5, color: H.muted2 },
  warn: { fontSize: 12.5, color: H.amber },
  fields: { gap: 4, borderTopWidth: 1, borderTopColor: H.divider, paddingTop: 8, marginTop: 2 },
  fieldsTitle: { fontSize: 12.5, fontWeight: '600', color: H.navy },
})

import { useEffect, useMemo, useRef, useState } from 'react'
import { Share as NativeShare, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { useHolderStore } from '@/components/holder/HolderStore'
import { ConfirmModal, QrCode, SelectField } from '@/components/dashboard/overlays'
import { Button, Card, Checkbox, EmptyState, HolderScreen, PageTitle, SectionLabel, StatusPill } from '@/components/dashboard/ui'
import { DEFAULT_SHARING, formatDateTime, type CredentialSharingSettings, type HolderShareLink } from '@/data/holderMockData'

const VISIBILITY_OPTIONS = [
  { value: 'private' as const, label: 'Private — share links only' },
  { value: 'unlisted' as const, label: 'Unlisted — anyone with the credential URL' },
  { value: 'public' as const, label: 'Public — publicly accessible' },
]
const PDF_OPTIONS = [
  { value: 'private' as const, label: 'Private — wallet only' },
  { value: 'link' as const, label: 'Allow only share links marked for PDF access' },
  { value: 'public' as const, label: 'Allow public downloads' },
]
const EXPIRY_OPTIONS = [1, 7, 14, 30].map(days => ({ value: days, label: `${days} days` }))

const isActive = (link: HolderShareLink) => !link.revokedAt && new Date(link.expiresAt).getTime() > Date.now()

function randomToken(length = 14) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}

export default function ShareCredential() {
  const params = useLocalSearchParams<{ certificate?: string }>()
  const { credentials, shareLinks, setShareLinks } = useHolderStore()
  const [certificateId, setCertificateId] = useState(params.certificate ?? credentials[0]?.certificateId ?? '')
  const [settingsById, setSettingsById] = useState<Record<string, CredentialSharingSettings>>({})
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsNotice, setSettingsNotice] = useState('')
  const [expiry, setExpiry] = useState(7)
  const [allowPdf, setAllowPdf] = useState(false)
  const [generatedUrl, setGeneratedUrl] = useState('')
  const [showQr, setShowQr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<HolderShareLink | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const later = (fn: () => void, ms = 600) => { timers.current.push(setTimeout(fn, ms)) }

  const resetForCertificate = () => {
    setGeneratedUrl('')
    setShowQr(false)
    setSettingsNotice('')
  }

  // Opening Share from a certificate card preselects that credential
  // (state adjusted during render when the route param changes).
  const [seenParam, setSeenParam] = useState(params.certificate)
  if (params.certificate !== seenParam) {
    setSeenParam(params.certificate)
    if (params.certificate && credentials.some(item => item.certificateId === params.certificate)) {
      setCertificateId(params.certificate)
      setGeneratedUrl('')
      setShowQr(false)
      setSettingsNotice('')
    }
  }

  const selected = useMemo(() => credentials.find(item => item.certificateId === certificateId), [credentials, certificateId])
  const settings = settingsById[certificateId] ?? DEFAULT_SHARING
  const links = shareLinks[certificateId] ?? []

  const updateSetting = <K extends keyof CredentialSharingSettings>(key: K, value: CredentialSharingSettings[K]) => {
    if (settingsSaving || !certificateId) return
    const id = certificateId
    setSettingsById(current => ({ ...current, [id]: { ...settings, [key]: value } }))
    setSettingsSaving(true)
    setSettingsNotice('')
    later(() => {
      // As on the website, changing privacy settings revokes existing share links.
      const hadActive = (shareLinks[id] ?? []).some(isActive)
      setShareLinks(id, current => current.map(link => ({ ...link, revokedAt: link.revokedAt ?? new Date().toISOString() })))
      setGeneratedUrl('')
      setShowQr(false)
      setSettingsSaving(false)
      setSettingsNotice(hadActive ? 'Settings saved. Existing share links were revoked.' : 'Settings saved.')
    })
  }

  const generateLink = () => {
    if (!certificateId) return
    const id = certificateId
    setBusy(true)
    later(() => {
      const now = new Date()
      const link: HolderShareLink = {
        id: Date.now(),
        url: `https://certifyvault.com/share/${randomToken()}`,
        allowPdfDownload: allowPdf,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + expiry * 86_400_000).toISOString(),
        revokedAt: null,
      }
      setShareLinks(id, current => [link, ...current])
      setGeneratedUrl(link.url)
      setShowQr(false)
      setBusy(false)
    })
  }

  const confirmRevoke = () => {
    const target = revokeTarget
    setRevokeTarget(null)
    if (!target) return
    setBusy(true)
    later(() => {
      setShareLinks(certificateId, current => current.map(link => link.id === target.id ? { ...link, revokedAt: new Date().toISOString() } : link))
      if (generatedUrl === target.url) { setGeneratedUrl(''); setShowQr(false) }
      setBusy(false)
    }, 400)
  }

  const shareGenerated = () => {
    if (!generatedUrl) return
    void NativeShare.share({ message: generatedUrl, url: generatedUrl, title: selected?.title ?? 'CertifyVault credential' })
  }

  const settingsDisabled = settingsSaving || !selected

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageTitle title="Share Credential" subtitle="Manage public visibility, private download access, and revocable share links." />

        {!credentials.length ? (
          <EmptyState>Claim a credential before configuring sharing.</EmptyState>
        ) : (
          <>
            <SelectField
              label="Credential"
              value={certificateId}
              disabled={settingsSaving}
              onChange={value => { setCertificateId(value); resetForCertificate() }}
              options={credentials.map(item => ({ value: item.certificateId, label: item.title, description: item.certificateId }))}
            />

            <Card style={{ padding: 20, gap: 16 }}>
              <SectionLabel>Credential privacy</SectionLabel>
              <SelectField label="Public page visibility" value={settings.visibility} disabled={settingsDisabled} onChange={value => updateSetting('visibility', value)} options={VISIBILITY_OPTIONS} />
              <SelectField label="PDF download policy" value={settings.pdfDownloadPolicy} disabled={settingsDisabled} onChange={value => updateSetting('pdfDownloadPolicy', value)} options={PDF_OPTIONS} />
              <View style={{ gap: 6 }}>
                <Checkbox label="Show my name on public verification" checked={settings.showRecipientName} disabled={settingsDisabled} onChange={value => updateSetting('showRecipientName', value)} />
                <Checkbox label="Allow structured credential export" checked={settings.allowStructuredExport} disabled={settingsDisabled} onChange={value => updateSetting('allowStructuredExport', value)} />
              </View>
              {settingsSaving ? <Text style={s.notice}>Saving…</Text> : settingsNotice ? <Text style={s.notice} accessibilityLiveRegion="polite">{settingsNotice}</Text> : null}
            </Card>

            <Card style={{ padding: 20, gap: 14 }}>
              <SectionLabel>Create temporary share link</SectionLabel>
              <Text style={s.muted}>{selected?.title}</Text>
              <SelectField label="Expires after" value={expiry} disabled={busy} onChange={setExpiry} options={EXPIRY_OPTIONS} />
              <Checkbox label="Allow PDF download on this link" checked={allowPdf} disabled={busy} onChange={setAllowPdf} />
              <Button label="Generate secure link" icon="link-outline" loading={busy && !revokeTarget} disabled={busy || !certificateId} onPress={generateLink} style={{ minHeight: 50 }} />

              {generatedUrl ? (
                <View style={s.linkBox}>
                  <View style={s.linkRow}>
                    <Text style={s.linkText} selectable numberOfLines={2} accessibilityLabel="Generated credential share link">{generatedUrl}</Text>
                    <Pressable onPress={shareGenerated} accessibilityRole="button" accessibilityLabel="Share link" hitSlop={6} style={s.linkAction}>
                      <Ionicons name="share-social-outline" size={16} color={H.brand} />
                      <Text style={s.linkActionText}>Share</Text>
                    </Pressable>
                    <Pressable onPress={() => setShowQr(value => !value)} accessibilityRole="button" accessibilityLabel="Toggle QR code" accessibilityState={{ expanded: showQr }} hitSlop={6} style={s.qrToggle}>
                      <Ionicons name="qr-code-outline" size={17} color={H.brand} />
                    </Pressable>
                  </View>
                  <Text style={s.tip}>Long-press the link to copy it.</Text>
                  {showQr ? <View style={{ marginTop: 14 }}><QrCode value={generatedUrl} size={180} /></View> : null}
                </View>
              ) : null}
            </Card>

            <View style={{ gap: 14 }}>
              <SectionLabel>Share links</SectionLabel>
              {links.length === 0 ? (
                <View style={s.emptyLinks}><Text style={s.muted}>No share links have been created.</Text></View>
              ) : links.map(link => {
                const active = isActive(link)
                return (
                  <View key={link.id} style={s.linkCard}>
                    <Text style={s.linkCreated}>Created {formatDateTime(link.createdAt)}</Text>
                    <Text style={s.linkMeta}>Expires {formatDateTime(link.expiresAt)} · PDF {link.allowPdfDownload ? 'allowed' : 'not allowed'}</Text>
                    <View style={s.linkFoot}>
                      <StatusPill label={active ? 'Active' : link.revokedAt ? 'Revoked' : 'Expired'} tone={active ? 'green' : 'gray'} />
                      {active ? <Button label="Revoke" icon="ban-outline" variant="dangerOutline" small disabled={busy} onPress={() => setRevokeTarget(link)} /> : null}
                    </View>
                  </View>
                )
              })}
            </View>
          </>
        )}
      </HolderScreen>

      <ConfirmModal
        visible={!!revokeTarget}
        title="Revoke this share link?"
        message="Anyone using this link will lose access to the credential immediately. This cannot be undone."
        confirmLabel="Revoke"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={confirmRevoke}
      />
    </View>
  )
}

const s = StyleSheet.create({
  muted: { fontSize: 14, color: H.muted },
  notice: { fontSize: 12.5, color: H.muted2 },
  linkBox: { borderRadius: 12, backgroundColor: '#F7F9FF', padding: 14 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  linkText: { flex: 1, fontSize: 13.5, color: H.navy },
  linkAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4 },
  linkActionText: { fontSize: 13.5, fontWeight: '500', color: H.brand },
  qrToggle: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  tip: { marginTop: 6, fontSize: 11.5, color: H.muted3 },
  emptyLinks: { borderRadius: 12, backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingVertical: 18 },
  linkCard: { borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, backgroundColor: '#FFFFFF', padding: 18 },
  linkCreated: { fontSize: 14, fontWeight: '600', color: H.navy },
  linkMeta: { marginTop: 4, fontSize: 12, color: H.muted, lineHeight: 17 },
  linkFoot: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
})

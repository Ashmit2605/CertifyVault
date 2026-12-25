import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  RefreshControl,
  Share as NativeShare,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import QRCode from 'react-native-qrcode-svg'
import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { ConfirmModal, SelectField } from '@/components/dashboard/overlays'
import {
  Banner,
  Button,
  Card,
  Checkbox,
  EmptyState,
  HolderScreen,
  PageTitle,
  SectionLabel,
  StatusPill,
  useToast,
} from '@/components/dashboard/ui'
import { Pressable } from '@/components/ui/pressable'
import {
  createHolderShareLink,
  getHolderCredentials,
  getHolderShareLinks,
  getHolderSharingSettings,
  revokeHolderShareLink,
  updateHolderSharingSettings,
  type CredentialShareLink,
  type CredentialSharingSettings,
  type WalletCredential,
} from '@/lib/api/dashboard'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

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
function linkStatus(link: CredentialShareLink): 'active' | 'expired' | 'revoked' | 'unknown' {
  if (link.revokedAt) return 'revoked'
  const expiresAt = new Date(link.expiresAt).getTime()
  if (Number.isNaN(expiresAt)) return 'unknown'
  return expiresAt > Date.now() ? 'active' : 'expired'
}

function formatDateTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function ShareCredential() {
  const params = useLocalSearchParams<{ certificate?: string }>()
  const requireToken = useApiToken()
  const {
    data,
    loading: credentialsLoading,
    error: credentialsError,
    reload: reloadCredentials,
  } = useApiQuery(getHolderCredentials, 'Unable to load your certificates.')
  const credentials = useMemo(() => data ?? [], [data])
  const [certificateSelection, setCertificateSelection] = useState(params.certificate ?? '')
  const [settings, setSettings] = useState<CredentialSharingSettings | null>(null)
  const [links, setLinks] = useState<CredentialShareLink[]>([])
  const [settingsLoading, setSettingsLoading] = useState(false)
  const [settingsLoadedFor, setSettingsLoadedFor] = useState<string | null>(null)
  const [settingsError, setSettingsError] = useState('')
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [linksLoading, setLinksLoading] = useState(false)
  const [linksLoadedFor, setLinksLoadedFor] = useState<string | null>(null)
  const [linksError, setLinksError] = useState('')
  const [busy, setBusy] = useState(false)
  const [operationError, setOperationError] = useState('')
  const [notice, setNotice] = useState('')
  const [expiry, setExpiry] = useState(7)
  const [allowPdf, setAllowPdf] = useState(false)
  const [generatedUrl, setGeneratedUrl] = useState('')
  const [showQr, setShowQr] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<CredentialShareLink | null>(null)
  const [pendingSettings, setPendingSettings] = useState<CredentialSharingSettings | null>(null)
  const [toast, showToast] = useToast()
  const settingsRequestId = useRef(0)
  const linksRequestId = useRef(0)

  const certificateId = useMemo(() => {
    if (certificateSelection && credentials.some(item => item.certificateId === certificateSelection)) {
      return certificateSelection
    }
    if (params.certificate && credentials.some(item => item.certificateId === params.certificate)) {
      return params.certificate
    }
    return credentials[0]?.certificateId ?? ''
  }, [certificateSelection, credentials, params.certificate])

  const loadSettings = useCallback(async (): Promise<boolean> => {
    if (!certificateId) return false
    const targetId = certificateId
    const requestId = ++settingsRequestId.current
    setSettingsLoading(true)
    setSettingsError('')
    try {
      const token = await requireToken()
      const loadedSettings = await getHolderSharingSettings(token, targetId)
      if (requestId !== settingsRequestId.current) return false
      setSettings(loadedSettings)
      setSettingsLoadedFor(targetId)
      return true
    } catch (loadError) {
      if (requestId === settingsRequestId.current) {
        setSettingsError(loadError instanceof Error ? loadError.message : 'Sharing settings could not be loaded.')
      }
      return false
    } finally {
      if (requestId === settingsRequestId.current) setSettingsLoading(false)
    }
  }, [certificateId, requireToken])

  const loadLinks = useCallback(async (): Promise<boolean> => {
    if (!certificateId) return false
    const targetId = certificateId
    const requestId = ++linksRequestId.current
    setLinksLoading(true)
    setLinksError('')
    try {
      const token = await requireToken()
      const loadedLinks = await getHolderShareLinks(token, targetId)
      if (requestId !== linksRequestId.current) return false
      setLinks(loadedLinks)
      setLinksLoadedFor(targetId)
      return true
    } catch (loadError) {
      if (requestId === linksRequestId.current) {
        setLinksError(loadError instanceof Error ? loadError.message : 'Share-link history could not be loaded.')
      }
      return false
    } finally {
      if (requestId === linksRequestId.current) setLinksLoading(false)
    }
  }, [certificateId, requireToken])

  useEffect(() => {
    if (!certificateId) return
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      void loadSettings()
      void loadLinks()
    })
    return () => {
      active = false
      settingsRequestId.current += 1
      linksRequestId.current += 1
    }
  }, [certificateId, loadLinks, loadSettings])

  const selected = useMemo(
    () => credentials.find(item => item.certificateId === certificateId),
    [certificateId, credentials],
  )

  const requestSettingChange = <K extends keyof CredentialSharingSettings>(
    key: K,
    value: CredentialSharingSettings[K],
  ) => {
    if (!settings || settingsLoadedFor !== certificateId || settingsSaving || busy) return
    if (settings[key] === value) return
    setPendingSettings({ ...settings, [key]: value })
  }

  const saveSettings = async () => {
    const next = pendingSettings
    const targetId = certificateId
    const previous = settings
    if (!next || !targetId || settingsLoadedFor !== targetId || !previous || settingsSaving) return
    if (
      next.visibility === previous.visibility &&
      next.pdfDownloadPolicy === previous.pdfDownloadPolicy &&
      next.showRecipientName === previous.showRecipientName &&
      next.allowStructuredExport === previous.allowStructuredExport
    ) {
      setPendingSettings(null)
      return
    }
    setSettingsSaving(true)
    setOperationError('')
    setNotice('')
    try {
      const token = await requireToken()
      const saved = await updateHolderSharingSettings(token, targetId, next)
      setSettings(saved)
      setSettingsLoadedFor(targetId)
      setGeneratedUrl('')
      setShowQr(false)
      const [settingsRefreshed, linksRefreshed] = await Promise.all([loadSettings(), loadLinks()])
      if (!settingsRefreshed && !linksRefreshed) {
        setNotice('Settings were saved, but settings and share-link history could not be refreshed.')
      } else if (!settingsRefreshed) {
        setNotice('Settings were saved, but the latest settings could not be refreshed.')
      } else if (!linksRefreshed) {
        setNotice('Settings were saved, but share-link history could not be refreshed.')
      } else {
        setNotice('Settings saved. Existing active share links were revoked.')
      }
    } catch (saveError) {
      setOperationError(saveError instanceof Error ? saveError.message : 'Sharing settings could not be saved.')
    } finally {
      setSettingsSaving(false)
      setPendingSettings(null)
    }
  }

  const generateLink = async () => {
    if (!certificateId || busy || settingsSaving) return
    setBusy(true)
    setOperationError('')
    setNotice('')
    try {
      const token = await requireToken()
      const link = await createHolderShareLink(token, certificateId, expiry, allowPdf)
      setGeneratedUrl(link.url)
      setShowQr(false)
      const linksRefreshed = await loadLinks()
      setNotice(linksRefreshed
        ? 'Secure share link created.'
        : 'Secure share link created. Copy or share it below; link history could not be refreshed.')
    } catch (createError) {
      setOperationError(createError instanceof Error ? createError.message : 'A share link could not be created.')
    } finally {
      setBusy(false)
    }
  }

  const confirmRevoke = async () => {
    const target = revokeTarget
    if (!target || !certificateId || busy || settingsSaving) return
    setRevokeTarget(null)
    setBusy(true)
    setOperationError('')
    setNotice('')
    try {
      const token = await requireToken()
      await revokeHolderShareLink(token, certificateId, target.id)
      setLinks(current => current.map(link =>
        link.id === target.id ? { ...link, revokedAt: new Date().toISOString() } : link,
      ))
      setGeneratedUrl('')
      setShowQr(false)
      const linksRefreshed = await loadLinks()
      setNotice(linksRefreshed
        ? 'Share link revoked.'
        : 'Share link revoked, but link history could not be refreshed.')
    } catch (revokeError) {
      setOperationError(revokeError instanceof Error ? revokeError.message : 'The share link could not be revoked.')
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async () => {
    if (!generatedUrl) return
    try {
      await Clipboard.setStringAsync(generatedUrl)
      showToast('Share link copied.')
    } catch {
      showToast('Unable to copy the share link.')
    }
  }

  const shareGenerated = async () => {
    if (!generatedUrl) return
    try {
      await NativeShare.share({
        title: selected?.title ?? 'CertifyVault credential',
        message: generatedUrl,
        url: generatedUrl,
      })
    } catch {
      showToast('Unable to open the share sheet.')
    }
  }

  const refreshAll = async () => {
    if (busy || settingsSaving || pendingSettings !== null) return
    await reloadCredentials()
    await Promise.all([loadSettings(), loadLinks()])
  }

  const settingsReady = settingsLoadedFor === certificateId && settings !== null
  const settingsDisabled = !settingsReady || settingsLoading || settingsSaving || busy || !selected

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={
        <RefreshControl
          refreshing={credentialsLoading || settingsLoading || linksLoading}
          onRefresh={() => void refreshAll()}
          tintColor={H.brand}
        />
      }>
        <PageTitle
          title="Share Credential"
          subtitle="Manage public visibility, private download access, and revocable share links."
        />

        {credentialsError ? (
          <Banner tone="error" action={<Button label="Retry" small variant="outline" onPress={() => void reloadCredentials()} />}>
            {credentialsError}
          </Banner>
        ) : null}
        {operationError ? <Banner tone="error">{operationError}</Banner> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}

        {credentialsLoading && !data ? (
          <View style={s.loadingState}><ActivityIndicator color={H.brand} /><Text style={s.muted}>Loading certificates…</Text></View>
        ) : credentialsError && !data ? null : !credentials.length ? (
          <EmptyState>Claim a credential before configuring sharing.</EmptyState>
        ) : (
          <>
            <SelectField
              label="Credential"
              value={certificateId}
              disabled={settingsSaving || busy || pendingSettings !== null}
              onChange={value => {
                setCertificateSelection(value)
                setSettings(null)
                setSettingsLoadedFor(null)
                setSettingsLoading(true)
                setSettingsError('')
                setLinksLoadedFor(null)
                setLinksLoading(true)
                setLinksError('')
                setGeneratedUrl('')
                setShowQr(false)
                setNotice('')
              }}
              options={credentials.map((item: WalletCredential) => ({
                value: item.certificateId,
                label: item.title,
                description: item.certificateId,
              }))}
            />

            {!settingsReady && (!settingsError || settingsLoading) ? (
              <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
                <ActivityIndicator color={H.brand} />
                <Text style={[s.muted, { marginTop: 8 }]}>Loading sharing settings…</Text>
              </Card>
            ) : !settingsReady ? (
              <Card style={{ gap: 12 }}>
                {settingsError ? <Banner tone="error">{settingsError}</Banner> : <Text style={s.muted}>Sharing settings are not available until they load successfully.</Text>}
                <Button label="Retry settings" small variant="outline" loading={settingsLoading} disabled={settingsLoading || busy} onPress={() => void loadSettings()} />
              </Card>
            ) : settings ? (
              <Card style={{ padding: 20, gap: 16 }}>
                <SectionLabel>Credential privacy</SectionLabel>
                {settingsError ? (
                  <Banner tone="error" action={<Button label="Retry" small variant="outline" disabled={settingsLoading || busy} onPress={() => void loadSettings()} />}>
                    {settingsError}
                  </Banner>
                ) : null}
                <SelectField
                  label="Public page visibility"
                  value={settings.visibility}
                  disabled={settingsDisabled}
                  onChange={value => requestSettingChange('visibility', value)}
                  options={VISIBILITY_OPTIONS}
                />
                <SelectField
                  label="PDF download policy"
                  value={settings.pdfDownloadPolicy}
                  disabled={settingsDisabled}
                  onChange={value => requestSettingChange('pdfDownloadPolicy', value)}
                  options={PDF_OPTIONS}
                />
                <View style={{ gap: 6 }}>
                  <Checkbox
                    label="Show my name on public verification"
                    checked={settings.showRecipientName}
                    disabled={settingsDisabled}
                    onChange={value => requestSettingChange('showRecipientName', value)}
                  />
                  <Checkbox
                    label="Allow structured credential export"
                    checked={settings.allowStructuredExport}
                    disabled={settingsDisabled}
                    onChange={value => requestSettingChange('allowStructuredExport', value)}
                  />
                </View>
                {settingsSaving ? <Text style={s.notice}>Saving…</Text> : null}
              </Card>
            ) : null}

            <Card style={{ padding: 20, gap: 14 }}>
              <SectionLabel>Create temporary share link</SectionLabel>
              <Text style={s.muted}>{selected?.title}</Text>
              <SelectField
                label="Expires after"
                value={expiry}
                disabled={settingsDisabled}
                onChange={setExpiry}
                options={EXPIRY_OPTIONS}
              />
              <Checkbox
                label="Allow PDF download on this link"
                checked={allowPdf}
                disabled={settingsDisabled}
                onChange={setAllowPdf}
              />
              <Button
                label="Generate secure link"
                icon="link-outline"
                loading={busy}
                disabled={settingsDisabled || !certificateId}
                onPress={() => void generateLink()}
                style={{ minHeight: 50 }}
              />

              {generatedUrl ? (
                <View style={s.linkBox}>
                  <View style={s.linkRow}>
                    <Text style={s.linkText} selectable numberOfLines={2} accessibilityLabel="Generated credential share link">
                      {generatedUrl}
                    </Text>
                    <Pressable
                      onPress={() => void copyLink()}
                      accessibilityRole="button"
                      accessibilityLabel="Copy share link"
                      hitSlop={6}
                      style={s.linkAction}
                    >
                      <Ionicons name="copy-outline" size={16} color={H.brand} />
                      <Text style={s.linkActionText}>Copy</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void shareGenerated()}
                      accessibilityRole="button"
                      accessibilityLabel="Share link"
                      hitSlop={6}
                      style={s.linkAction}
                    >
                      <Ionicons name="share-social-outline" size={16} color={H.brand} />
                    </Pressable>
                    <Pressable
                      onPress={() => setShowQr(value => !value)}
                      accessibilityRole="button"
                      accessibilityLabel="Toggle QR code"
                      accessibilityState={{ expanded: showQr }}
                      hitSlop={6}
                      style={s.qrToggle}
                    >
                      <Ionicons name="qr-code-outline" size={17} color={H.brand} />
                    </Pressable>
                  </View>
                  {showQr ? (
                    <View style={s.qrContainer}>
                      <QRCode value={generatedUrl} size={180} />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </Card>

            <View style={{ gap: 14 }}>
              <SectionLabel>Share links</SectionLabel>
              {linksError ? (
                <Banner tone="error" action={<Button label="Retry links" small variant="outline" loading={linksLoading} disabled={linksLoading || busy || settingsSaving} onPress={() => void loadLinks()} />}>
                  {linksError}
                </Banner>
              ) : null}
              {linksLoading && linksLoadedFor !== certificateId ? (
                <View style={s.emptyLinks}><ActivityIndicator color={H.brand} /></View>
              ) : linksLoadedFor !== certificateId ? null : links.length === 0 ? (
                <View style={s.emptyLinks}><Text style={s.muted}>No share links have been created.</Text></View>
              ) : links.map(link => {
                const status = linkStatus(link)
                const active = status === 'active'
                return (
                  <View key={link.id} style={s.linkCard}>
                    <Text style={s.linkCreated}>Created {formatDateTime(link.createdAt)}</Text>
                    <Text style={s.linkMeta}>
                      Expires {formatDateTime(link.expiresAt)} · PDF {link.allowPdfDownload ? 'allowed' : 'not allowed'}
                    </Text>
                    <View style={s.linkFoot}>
                      <StatusPill
                        label={status === 'active' ? 'Active' : status === 'revoked' ? 'Revoked' : status === 'expired' ? 'Expired' : 'Status unavailable'}
                        tone={status === 'active' ? 'green' : status === 'revoked' ? 'red' : status === 'expired' ? 'gray' : 'amber'}
                      />
                      {active ? (
                        <Button
                          label="Revoke"
                          icon="ban-outline"
                          variant="dangerOutline"
                          small
                          disabled={busy || settingsSaving}
                          onPress={() => setRevokeTarget(link)}
                        />
                      ) : null}
                    </View>
                  </View>
                )
              })}
            </View>
          </>
        )}
      </HolderScreen>

      <ConfirmModal
        visible={pendingSettings !== null}
        title="Update sharing settings?"
        message="Saving sharing settings revokes all existing active share links. Anyone using those links will lose access. Continue?"
        confirmLabel="Save and revoke links"
        busy={settingsSaving}
        onCancel={() => { if (!settingsSaving) setPendingSettings(null) }}
        onConfirm={() => void saveSettings()}
      />

      <ConfirmModal
        visible={!!revokeTarget}
        title="Revoke this share link?"
        message="Anyone using this link will lose access to the credential immediately. This cannot be undone."
        confirmLabel="Revoke"
        busy={busy}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void confirmRevoke()}
      />
      {toast}
    </View>
  )
}

const s = StyleSheet.create({
  muted: { fontSize: 14, color: H.muted },
  notice: { fontSize: 12.5, color: H.muted2 },
  loadingState: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: 10 },
  linkBox: { borderRadius: 12, backgroundColor: '#F7F9FF', padding: 14 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  linkText: { flex: 1, fontSize: 13.5, color: H.navy },
  linkAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  linkActionText: { fontSize: 13, fontWeight: '500', color: H.brand },
  qrToggle: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  qrContainer: { marginTop: 14, alignItems: 'center' },
  emptyLinks: { minHeight: 64, borderRadius: 12, backgroundColor: '#FFFFFF', paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  linkCard: { borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, backgroundColor: '#FFFFFF', padding: 18 },
  linkCreated: { fontSize: 14, fontWeight: '600', color: H.navy },
  linkMeta: { marginTop: 4, fontSize: 12, color: H.muted, lineHeight: 17 },
  linkFoot: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
})

/**
 * Holder Settings (website: Components/HolderDashComponents/Settings.tsx at
 * /holderdashboard/settings, which also absorbs /profile and /security). The
 * file keeps the `profile` route name used by the existing navigation.
 *
 * Sections, in website order: header card, Your profile (photo, full name,
 * email, Save) and Security (password and two-factor, add a passkey,
 * registered passkeys, recovery note, log out of all devices).
 *
 * Backed by the same endpoints as the website (GET /settings, PATCH
 * /settings/profile, PUT and DELETE /settings/avatar, GET and DELETE
 * /holder/passkeys, POST /settings/sessions/revoke-all), so changes appear on
 * both. Registering or verifying a passkey needs native passkey support that
 * the app does not have yet, so those two buttons are disabled with a notice,
 * as the website does in browsers without WebAuthn.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { LinearGradient } from 'expo-linear-gradient'
import { H } from '@/constants/dashboardTheme'
import { useSignOutAllDevices } from '@/components/auth/useSignOutAllDevices'
import { openAccountPortal } from '@/lib/auth/accountPortal'
import { ConfirmModal, Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, HolderScreen, TextField, type IconName } from '@/components/dashboard/ui'
import {
  AVATAR_TYPES,
  MAX_AVATAR_BYTES,
  getSettings,
  removeAvatar,
  updateProfile,
  uploadAvatar,
  validateFullName,
  type AvatarType,
} from '@/lib/api/settings'
import { listPasskeys, revokePasskey, type PasskeyRecord } from '@/lib/api/dashboard'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

const SLATE = { 900: '#0F172A', 600: '#475569', 500: '#64748B', 400: '#94A3B8', 200: '#E2E8F0', 100: '#F1F5F9' }
const SKY = { 50: '#F0F9FF', 200: '#BAE6FD', 600: '#0284C7', 700: '#0369A1' }
const FIELD_BG = '#F7F8FB'
const FIELD_BORDER = '#E6E9F0'
const SUBTLE = '#5B647A'

type RefreshHandler = () => Promise<void>
type RegisterRefreshHandler = (handler: RefreshHandler) => () => void

/** Native passkey registration/verification is not built into the app yet. */
const PASSKEYS_SUPPORTED = false

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)
const formatDateTime = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function HolderSettings() {
  const [accountInfo, setAccountInfo] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshingRef = useRef(false)
  const refreshHandlers = useRef(new Set<RefreshHandler>())
  const registerRefreshHandler = useCallback<RegisterRefreshHandler>(handler => {
    refreshHandlers.current.add(handler)
    return () => { refreshHandlers.current.delete(handler) }
  }, [])
  const refresh = useCallback(async () => {
    if (refreshingRef.current) return
    refreshingRef.current = true
    setRefreshing(true)
    try {
      await Promise.allSettled(Array.from(refreshHandlers.current, handler => handler()))
    } finally {
      refreshingRef.current = false
      setRefreshing(false)
    }
  }, [])
  const manageAccount = async () => {
    try {
      const opened = await openAccountPortal()
      if (!opened) setAccountInfo(true)
    } catch {
      setAccountInfo(true)
    }
  }
  return (
    <HolderScreen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refresh()}
          tintColor={H.brand}
          colors={[H.brand]}
        />
      }
    >
      <View style={s.headerCard}>
        <Text style={s.eyebrow}>SETTINGS</Text>
        <Text style={s.headerTitle}>Account settings</Text>
        <Text style={s.headerSub}>Manage your profile and account security.</Text>
      </View>

      <View style={s.panel}>
        <Text style={s.panelTitle}>Your profile</Text>
        <Text style={s.panelSub}>Manage your CertifyVault account profile.</Text>
        <ProfileSection onManageAccount={manageAccount} registerRefreshHandler={registerRefreshHandler} />
      </View>

      <View style={s.panel}>
        <Text style={s.panelTitle}>Security</Text>
        <Text style={s.panelSub}>Manage sign-in security and registered passkeys.</Text>
        <SecuritySection onManageAccount={manageAccount} registerRefreshHandler={registerRefreshHandler} />
      </View>

      <Dialog visible={accountInfo} onClose={() => setAccountInfo(false)} title="Couldn’t open account page" subtitle="Email, password and two-factor settings">
        <Text style={s.body}>
          Your account page couldn’t be opened on this device. You can change your email, password and two-factor authentication from Settings on the CertifyVault website.
        </Text>
        <Button label="Got it" onPress={() => setAccountInfo(false)} />
      </Dialog>
    </HolderScreen>
  )
}

// ── Profile ───────────────────────────────────────────────────────────────

function ProfileSection({
  onManageAccount,
  registerRefreshHandler,
}: {
  onManageAccount: () => void
  registerRefreshHandler: RegisterRefreshHandler
}) {
  const requireToken = useApiToken()
  const { data: profile, setData: setProfile, loading, error: loadError, reload } = useApiQuery(getSettings, 'Unable to load profile.')
  const [fullName, setFullName] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const loadedName = useRef<string | null>(null)

  const locked = (loading && !profile) || saving
  const photo = profile?.avatarData ?? null
  const shownError = error || loadError
  const reloadRef = useRef(reload)

  useEffect(() => {
    reloadRef.current = reload
  })

  useEffect(
    () => registerRefreshHandler(() => reloadRef.current()),
    [registerRefreshHandler],
  )

  // Fill the name when settings arrive, and after a refresh if it hasn't been edited.
  useEffect(() => {
    if (!profile) return
    if (loadedName.current === null || loadedName.current === fullName) {
      loadedName.current = profile.fullName
      setFullName(profile.fullName)
    }
    // Only react to new server data, not to typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile])

  const initials = fullName.split(/\s+/).filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase() || '?'

  const uploadPhoto = async () => {
    if (saving || !profile) return
    setError('')
    setSaving(true)
    setSaved(false)
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) {
        setError('No profile photo was selected.')
        return
      }
      const type = (asset.mimeType ?? 'image/jpeg') as AvatarType
      if (!AVATAR_TYPES.includes(type)) {
        setError('Choose a JPG, PNG or WEBP image.')
        return
      }
      if ((asset.fileSize ?? 0) > MAX_AVATAR_BYTES) {
        setError('Profile photos must be 4MB or smaller.')
        return
      }
      const avatarData = await uploadAvatar(await requireToken(), asset.uri, type)
      setProfile(current => (current ? { ...current, avatarData } : current))
      setSaved(true)
    } catch (uploadError) {
      const message = errorText(uploadError, 'Unable to select or save the profile photo.')
      setError(/permission|denied/i.test(message)
        ? 'Photo access was denied. Allow access and try again.'
        : message)
    } finally {
      setSaving(false)
    }
  }

  const removePhoto = async () => {
    setError('')
    setSaving(true)
    setSaved(false)
    try {
      await removeAvatar(await requireToken())
      setProfile(current => (current ? { ...current, avatarData: null } : current))
      setSaved(true)
    } catch (removeError) {
      setError(errorText(removeError, 'Unable to remove photo.'))
    } finally {
      setSaving(false)
    }
  }

  const save = async () => {
    const problem = validateFullName(fullName)
    if (problem) return setError(problem)
    setError('')
    setSaving(true)
    setSaved(false)
    try {
      const updated = await updateProfile(await requireToken(), fullName.trim())
      loadedName.current = updated.fullName
      setFullName(updated.fullName)
      setProfile(updated)
      setSaved(true)
    } catch (saveError) {
      setError(errorText(saveError, 'Unable to save profile.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <View style={{ marginTop: 16 }}>
      {shownError ? (
        <View style={{ marginBottom: 14 }}>
          <Banner
            tone="error"
            action={loadError ? <Button label="Retry" small variant="outline" onPress={() => void reload()} /> : undefined}
          >
            {shownError}
          </Banner>
        </View>
      ) : null}
      {loading && !profile ? (
        <View style={{ minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <ActivityIndicator color={H.brand} />
          <Text style={s.tiny}>Loading profile…</Text>
        </View>
      ) : null}

      <View style={s.avatarRow}>
        <LinearGradient colors={['#0050F5', '#0040C4']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={s.avatar}>
          {photo ? <Image source={{ uri: photo }} style={s.avatarImg} accessibilityLabel="Profile" /> : <Text style={s.avatarText}>{initials}</Text>}
        </LinearGradient>
        <View style={{ gap: 4, flex: 1 }}>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Pressable disabled={locked || !profile} onPress={() => void uploadPhoto()} accessibilityRole="button" style={({ pressed }) => [s.uploadBtn, pressed && { backgroundColor: '#E0F2FE' }, (locked || !profile) && { opacity: 0.5 }]}>
              <Ionicons name="cloud-upload-outline" size={14} color={SKY[700]} />
              <Text style={s.uploadText}>Upload photo</Text>
            </Pressable>
            <Pressable disabled={locked || !photo} onPress={() => void removePhoto()} accessibilityRole="button" style={[s.removeBtn, (locked || !photo) && { opacity: 0.5 }]}>
              <Ionicons name="trash-outline" size={14} color={SLATE[500]} />
              <Text style={s.removeText}>Remove</Text>
            </Pressable>
          </View>
          <Text style={s.tiny}>JPG, PNG or WEBP.</Text>
        </View>
      </View>

      <View style={{ gap: 14 }}>
        <TextField
          label="Full name"
          value={fullName}
          editable={!locked && !!profile}
          onChangeText={value => { setFullName(value); setSaved(false); if (error) setError('') }}
          autoComplete="name"
          maxLength={200}
        />
        <View style={{ gap: 6 }}>
          <TextField label="Email" value={profile?.email ?? ''} editable={false} />
          <Text style={s.tiny}>
            Email changes require verification.{' '}
            <Text style={s.inlineLink} onPress={onManageAccount} accessibilityRole="link">Manage email and account</Text>
          </Text>
        </View>
      </View>

      <View style={s.saveRow}>
        <Button label="Save changes" icon="save-outline" loading={saving} disabled={locked || !profile} onPress={() => void save()} />
        {saved ? (
          <View style={s.savedTag} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle-outline" size={16} color="#059669" />
            <Text style={s.savedText}>Saved.</Text>
          </View>
        ) : null}
      </View>
    </View>
  )
}

// ── Security ──────────────────────────────────────────────────────────────

function SecurityRow({ icon, title, subtitle, right }: { icon: IconName; title: string; subtitle: string; right?: React.ReactNode }) {
  return (
    <View style={s.securityRow}>
      <View style={s.rowIcon}><Ionicons name={icon} size={16} color={SUBTLE} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub}>{subtitle}</Text>
      </View>
      {right}
    </View>
  )
}

function SecuritySection({
  onManageAccount,
  registerRefreshHandler,
}: {
  onManageAccount: () => void
  registerRefreshHandler: RegisterRefreshHandler
}) {
  const requireToken = useApiToken()
  const signOutAllDevices = useSignOutAllDevices()
  const { data, loading, error: loadError, reload } = useApiQuery(listPasskeys, 'Passkeys could not be loaded.')
  const passkeys: PasskeyRecord[] = data ?? []
  const [deviceName, setDeviceName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revokeTarget, setRevokeTarget] = useState<PasskeyRecord | null>(null)
  const [confirmAll, setConfirmAll] = useState(false)
  const shownError = error || loadError
  const reloadRef = useRef(reload)

  useEffect(() => {
    reloadRef.current = reload
  })

  useEffect(
    () => registerRefreshHandler(() => reloadRef.current()),
    [registerRefreshHandler],
  )

  const revoke = async () => {
    const target = revokeTarget
    setRevokeTarget(null)
    if (!target) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await revokePasskey(await requireToken(), target.id)
      setNotice('Passkey revoked.')
      await reload()
    } catch (revokeError) {
      setError(errorText(revokeError, 'Passkey could not be revoked.'))
    } finally {
      setBusy(false)
    }
  }

  const logOutAll = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const message = await signOutAllDevices()
      setConfirmAll(false)
      if (message) {
        setError(message)
      }
    } catch (logoutError) {
      setConfirmAll(false)
      setError(errorText(logoutError, 'Could not log out of all devices.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ marginTop: 16 }}>
      {shownError ? (
        <View style={{ marginBottom: 14 }}>
          <Banner
            tone="error"
            action={loadError ? <Button label="Retry" small variant="outline" onPress={() => void reload()} /> : undefined}
          >
            {shownError}
          </Banner>
        </View>
      ) : null}
      {notice ? <View style={{ marginBottom: 14 }}><Banner tone="success">{notice}</Banner></View> : null}
      {!PASSKEYS_SUPPORTED ? (
        <View style={{ marginBottom: 14 }}>
          <Banner tone="warning">Registering and verifying passkeys isn’t available in the mobile app yet. Use the CertifyVault website for those; you can review and revoke passkeys here.</Banner>
        </View>
      ) : null}

      <SecurityRow
        icon="shield-checkmark-outline"
        title="Password and two-factor authentication"
        subtitle="Manage secure sign-in settings through Clerk."
        right={<Pressable onPress={onManageAccount} accessibilityRole="button" hitSlop={8}><Text style={s.manage}>Manage</Text></Pressable>}
      />

      <View style={s.box}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <View style={s.rowIcon}><Ionicons name="key-outline" size={16} color={SUBTLE} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.rowTitle}>Add a passkey</Text>
            <Text style={s.rowSub}>Use a device screen lock, biometric check, or security key to register.</Text>
          </View>
        </View>
        <View style={{ marginTop: 14 }}>
          <TextField label="Device label (optional)" value={deviceName} onChangeText={setDeviceName} maxLength={100} placeholder="e.g. Personal laptop" editable={PASSKEYS_SUPPORTED} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
          <Button label="Register passkey" disabled={!PASSKEYS_SUPPORTED || busy} />
          <Button label="Verify with passkey" icon="shield-checkmark-outline" variant="outline" disabled={!PASSKEYS_SUPPORTED || busy || passkeys.every(passkey => passkey.revokedAt !== null)} />
        </View>
      </View>

      <View style={s.listBox}>
        <View style={s.listHead}><Text style={s.rowTitle}>Registered passkeys</Text></View>
        {loading && !data ? (
          <View style={{ padding: 28, alignItems: 'center' }}><ActivityIndicator color={H.brand} /></View>
        ) : loadError && !data ? null : (
          passkeys.length === 0 ? (
            <Text style={s.emptyText}>No passkeys registered.</Text>
          ) : passkeys.map((passkey, index) => (
            <View key={passkey.id} style={[s.passkey, index > 0 && { borderTopWidth: 1, borderTopColor: FIELD_BORDER }]}>
              <Text style={s.passkeyName}>{passkey.deviceName || 'Unnamed passkey'}</Text>
              <Text style={s.rowSub}>
                Added {formatDateTime(passkey.createdAt)}
                {passkey.lastUsedAt ? ` · Last used ${formatDateTime(passkey.lastUsedAt)}` : ''}
              </Text>
              <View style={{ marginTop: 10, alignSelf: 'flex-start' }}>
                {passkey.revokedAt ? (
                  <View style={s.revokedTag}><Text style={s.revokedText}>Revoked</Text></View>
                ) : (
                  <Button label="Revoke" icon="trash-outline" variant="dangerOutline" small disabled={busy} onPress={() => setRevokeTarget(passkey)} />
                )}
              </View>
            </View>
          ))
        )}
      </View>

      <Text style={s.recovery}>
        If you lose all registered passkeys, recover access through your account provider and revoke lost authenticators here. Passkeys do not replace account recovery.
      </Text>

      <View style={s.dangerBox}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>
          <View style={[s.rowIcon, { borderColor: '#FECDD3' }]}><Ionicons name="log-out-outline" size={16} color="#E11D48" /></View>
          <View style={{ flex: 1 }}>
            <Text style={[s.rowTitle, { color: H.roseDark }]}>Log out of all devices</Text>
            <Text style={[s.rowSub, { color: '#E11D48' }]}>End every active Clerk session.</Text>
          </View>
        </View>
        <Button label="Log out all" variant="danger" small disabled={busy} onPress={() => setConfirmAll(true)} />
      </View>

      <ConfirmModal
        visible={!!revokeTarget}
        title="Revoke this passkey?"
        message={`${revokeTarget?.deviceName || 'This passkey'} will no longer be accepted for account verification.`}
        confirmLabel="Revoke"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void revoke()}
      />
      <ConfirmModal
        visible={confirmAll}
        title="Log out of all devices?"
        message="Every active Clerk session will end, including this one. You'll need to sign in again on each device."
        confirmLabel="Log out all"
        busy={busy}
        icon={{ name: 'warning-outline', color: '#DC2626', bg: '#FEF2F2' }}
        onCancel={() => !busy && setConfirmAll(false)}
        onConfirm={() => void logOutAll()}
      />
    </View>
  )
}

const s = StyleSheet.create({
  headerCard: { borderRadius: 24, borderWidth: 1, borderColor: SLATE[200], backgroundColor: '#FFFFFF', paddingHorizontal: 20, paddingVertical: 16 },
  eyebrow: { fontSize: 11.5, fontWeight: '600', letterSpacing: 2.4, color: SKY[600] },
  headerTitle: { marginTop: 4, fontSize: 23, fontWeight: '700', color: SLATE[900], letterSpacing: -0.3 },
  headerSub: { marginTop: 4, fontSize: 14, color: SLATE[600] },
  panel: { borderRadius: 24, borderWidth: 1, borderColor: SLATE[200], backgroundColor: '#FFFFFF', padding: 18 },
  panelTitle: { fontSize: 16, fontWeight: '600', color: SLATE[900] },
  panelSub: { marginTop: 2, fontSize: 14, color: SLATE[500] },
  body: { fontSize: 14, color: H.text2, lineHeight: 20 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 20 },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: H.brand, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', elevation: 3, shadowColor: H.brand, shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  uploadBtn: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 8, borderWidth: 1, borderColor: SKY[200], backgroundColor: SKY[50], paddingHorizontal: 12, paddingVertical: 8 },
  uploadText: { fontSize: 13, fontWeight: '600', color: SKY[700] },
  removeBtn: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: 8 },
  removeText: { fontSize: 13, fontWeight: '600', color: SLATE[500] },
  tiny: { fontSize: 12, color: SLATE[400], lineHeight: 17 },
  inlineLink: { fontWeight: '600', color: SKY[700] },
  saveRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: SLATE[200] },
  savedTag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  savedText: { fontSize: 14, fontWeight: '500', color: '#059669' },
  securityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 11, borderWidth: 1, borderColor: FIELD_BORDER, backgroundColor: FIELD_BG, padding: 14, marginBottom: 12 },
  rowIcon: { width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: FIELD_BORDER, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 13.5, fontWeight: '600', color: SLATE[900] },
  rowSub: { marginTop: 2, fontSize: 12, color: SUBTLE, lineHeight: 17 },
  manage: { fontSize: 13, fontWeight: '600', color: SKY[700] },
  box: { borderRadius: 11, borderWidth: 1, borderColor: FIELD_BORDER, backgroundColor: FIELD_BG, padding: 14, marginBottom: 12 },
  listBox: { borderRadius: 11, borderWidth: 1, borderColor: FIELD_BORDER, overflow: 'hidden', marginBottom: 12 },
  listHead: { backgroundColor: FIELD_BG, borderBottomWidth: 1, borderBottomColor: FIELD_BORDER, paddingHorizontal: 14, paddingVertical: 12 },
  emptyText: { padding: 24, textAlign: 'center', fontSize: 14, color: H.muted2 },
  passkey: { padding: 14 },
  passkeyName: { fontSize: 13.5, fontWeight: '600', color: SLATE[900] },
  revokedTag: { borderRadius: 999, backgroundColor: SLATE[100], paddingHorizontal: 12, paddingVertical: 4 },
  revokedText: { fontSize: 12, color: SLATE[500] },
  recovery: { fontSize: 12, lineHeight: 20, color: H.muted2, marginBottom: 16 },
  dangerBox: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: '#FECDD3', backgroundColor: H.roseBg, padding: 14, flexWrap: 'wrap' },
})

/**
 * Issuer Settings (website: Components/IssuerDashComponents/Settings/settings.tsx,
 * which also absorbs the old profile, security and password routes; those
 * mobile routes redirect here).
 *
 * Sections, in website order: header card (with inline toast), Your profile
 * (photo, full name, email, institution name, Save / Reset), Account security
 * (two-factor, password) and Log out of all devices.
 *
 * Backed by the same endpoints as the website (GET /settings, PATCH
 * /settings/profile, PUT and DELETE /settings/avatar, POST
 * /settings/sessions/revoke-all), so changes appear on both. "Manage" opens
 * Clerk's hosted account page, the mobile stand-in for openUserProfile().
 */
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, RefreshControl, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useUser } from '@clerk/expo'
import { LinearGradient } from 'expo-linear-gradient'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { useSignOutAllDevices } from '@/components/auth/useSignOutAllDevices'
import { ConfirmModal, Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, HolderScreen, TextField, type IconName } from '@/components/dashboard/ui'
import { openAccountPortal } from '@/lib/auth/accountPortal'
import {
  AVATAR_TYPES,
  MAX_AVATAR_BYTES,
  getSettings,
  removeAvatar,
  updateProfile,
  uploadAvatar,
  validateFullName,
  type AvatarType,
  type SettingsProfile,
} from '@/lib/api/settings'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'

type ModalKind = 'save' | 'reset' | 'logout'
type Toast = { type: 'success' | 'info'; text: string }

const MODAL_COPY: Record<ModalKind, { title: string; body: string; confirmLabel: string; danger?: boolean; icon: { name: IconName; color: string; bg: string } }> = {
  save: {
    title: 'Save changes?',
    body: 'You’re about to save changes to your profile settings.',
    confirmLabel: 'Save changes',
    icon: { name: 'save-outline', color: '#0050F5', bg: '#EFF4FF' },
  },
  reset: {
    title: 'Reset settings?',
    body: 'This will restore your profile settings to their last saved values. This can’t be undone.',
    confirmLabel: 'Reset',
    icon: { name: 'refresh', color: '#C2740B', bg: '#FFF6E9' },
  },
  logout: {
    title: 'Log out of all devices?',
    body: 'This immediately ends every active session, including the one you’re using right now.',
    confirmLabel: 'Log out all',
    danger: true,
    icon: { name: 'warning-outline', color: '#DC2626', bg: '#FEF2F2' },
  },
}

const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

export default function IssuerSettings() {
  const { user } = useUser()
  const requireToken = useApiToken()
  const signOutAllDevices = useSignOutAllDevices()
  const { data: profile, setData: setProfile, loading, error: loadError, reload } = useApiQuery(getSettings, 'Unable to load account settings.')

  const [fullName, setFullName] = useState('')
  const [institutionName, setInstitutionName] = useState('')
  const [modal, setModal] = useState<ModalKind | null>(null)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const [accountInfo, setAccountInfo] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Last values loaded into the form, to tell whether the user has unsaved edits.
  const formSource = useRef<{ fullName: string; institutionName: string } | null>(null)

  const locked = (loading && !profile) || saving
  const twoFactorEnabled = user?.twoFactorEnabled ?? profile?.twoFactorEnabled ?? false
  const avatarSrc = profile?.avatarData ?? null
  const savedInstitutionName = profile?.institutionName ?? ''

  const fillForm = (next: SettingsProfile) => {
    const values = { fullName: next.fullName, institutionName: next.institutionName ?? '' }
    formSource.current = values
    setFullName(values.fullName)
    setInstitutionName(values.institutionName)
  }

  // Fill the form when settings arrive, and again after a refresh if the user has no unsaved edits.
  useEffect(() => {
    if (!profile) return
    const source = formSource.current
    const untouched = !source || (source.fullName === fullName && source.institutionName === institutionName)
    if (untouched) fillForm(profile)
    // Only react to new server data, not to typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile])

  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  const showToast = (text: string, type: Toast['type'] = 'success') => {
    setToast({ type, text })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3800)
  }

  const manageAccount = async () => {
    if (!(await openAccountPortal())) setAccountInfo(true)
  }

  const pickAvatar = async () => {
    setError('')
    let result: Awaited<ReturnType<typeof ImagePicker.launchImageLibraryAsync>>
    try {
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 })
    } catch (pickerError) {
      setError(errorText(pickerError, 'Unable to open the photo library.'))
      return
    }
    if (result.canceled) return
    const asset = result.assets[0]
    const type = (asset.mimeType ?? 'image/jpeg') as AvatarType
    if (!AVATAR_TYPES.includes(type)) return setError('Upload a JPG, PNG, or WEBP image.')
    if ((asset.fileSize ?? 0) > MAX_AVATAR_BYTES) return setError('Profile photos must be 4MB or smaller.')
    setSaving(true)
    try {
      const avatarData = await uploadAvatar(await requireToken(), asset.uri, type)
      setProfile(current => (current ? { ...current, avatarData } : current))
      await reload()
      showToast('Profile photo updated.')
    } catch (uploadError) {
      setError(errorText(uploadError, 'Unable to save your profile photo.'))
    } finally {
      setSaving(false)
    }
  }

  const deleteAvatar = async () => {
    setError('')
    setSaving(true)
    try {
      await removeAvatar(await requireToken())
      setProfile(current => (current ? { ...current, avatarData: null } : current))
      await reload()
      showToast('Profile photo removed.')
    } catch (removeError) {
      setError(errorText(removeError, 'Unable to remove your profile photo.'))
    } finally {
      setSaving(false)
    }
  }

  const openSave = () => {
    const problem = validateFullName(fullName)
    if (problem) return setNameError(problem)
    setNameError('')
    setModal('save')
  }

  const confirm = async () => {
    if (!modal || saving) return
    const kind = modal
    setError('')
    setSaving(true)

    if (kind === 'logout') {
      const message = await signOutAllDevices()
      setSaving(false)
      if (message) {
        setModal(null)
        setError(message)
      }
      return
    }

    try {
      const token = await requireToken()
      if (kind === 'save') {
        const trimmedInstitution = institutionName.trim()
        // As on the website: only send the institution name when it changed to a non-empty value.
        const institutionToSend = trimmedInstitution && trimmedInstitution !== savedInstitutionName ? trimmedInstitution : undefined
        const updated = await updateProfile(token, fullName.trim(), institutionToSend)
        const merged = { ...updated, institutionName: updated.institutionName ?? institutionToSend ?? savedInstitutionName }
        setProfile(merged)
        fillForm(merged)
        await reload()
        showToast('Your changes have been saved.')
      } else {
        const saved = await getSettings(token)
        setProfile(saved)
        fillForm(saved)
        setNameError('')
        showToast('Profile settings reset.', 'info')
      }
      setModal(null)
    } catch (actionError) {
      setModal(null)
      setError(errorText(actionError, 'Unable to update account settings.'))
    } finally {
      setSaving(false)
    }
  }

  const copy = modal ? MODAL_COPY[modal] : null
  const shownError = error || loadError

  const refresh = async () => {
    setRefreshing(true)
    try {
      await reload()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        {/* Header card, with the toast inline as on the website */}
        <View style={s.panel}>
          <Text style={s.eyebrow}>SETTINGS</Text>
          <Text style={s.headerTitle}>Account settings</Text>
          <Text style={s.headerSub}>Manage your profile information and issuer account security.</Text>
          {toast ? (
            <View accessibilityLiveRegion="polite" style={[s.toast, toast.type === 'success' ? s.toastSuccess : s.toastInfo]}>
              <Ionicons name="checkmark-circle-outline" size={16} color={toast.type === 'success' ? '#047857' : '#0369A1'} />
              <Text style={[s.toastText, { color: toast.type === 'success' ? '#047857' : '#0369A1' }]}>{toast.text}</Text>
            </View>
          ) : null}
        </View>

        {shownError ? (
          <View style={{ gap: 8 }}>
            <Banner tone="error">{shownError}</Banner>
            <Button small variant="outline" label="Retry loading settings" onPress={() => void reload()} />
          </View>
        ) : null}
        {loading && !profile ? <ActivityIndicator color={H.brand} /> : null}

        {/* Your profile */}
        <View style={s.panel}>
          <Text style={s.panelTitle}>Your profile</Text>
          <Text style={s.panelSub}>Your personal and institution details.</Text>

          <View style={s.avatarRow}>
            <LinearGradient colors={['#0050F5', '#0040C4']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={s.avatar}>
              {avatarSrc
                ? <Image source={{ uri: avatarSrc }} style={s.avatarImg} accessibilityLabel="Profile photo" />
                : <Text style={s.avatarText}>{initials(fullName)}</Text>}
            </LinearGradient>
            <View style={{ gap: 6, flex: 1 }}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Button small variant="outline" icon="cloud-upload-outline" label="Upload photo" disabled={locked || !profile} onPress={() => void pickAvatar()} />
                <Button small variant="ghost" icon="trash-outline" label="Remove" disabled={locked || !avatarSrc} onPress={() => void deleteAvatar()} />
              </View>
              <Text style={s.tiny}>JPG, PNG or WEBP. Max 4MB.</Text>
            </View>
          </View>

          <View style={{ gap: 14 }}>
            <View style={{ gap: 6 }}>
              <TextField
                label="Full name"
                value={fullName}
                onChangeText={text => { setFullName(text); if (nameError) setNameError('') }}
                editable={!locked && !!profile}
                maxLength={200}
                autoCapitalize="words"
              />
              {nameError ? <Text style={s.fieldError} accessibilityRole="alert">{nameError}</Text> : null}
            </View>
            <View style={{ gap: 6 }}>
              <TextField label="Email" value={profile?.email ?? ''} editable={false} />
              <Text style={s.tiny}>
                Email changes require verification.{' '}
                <Text style={s.link} onPress={() => void manageAccount()} accessibilityRole="link">Manage email</Text>
              </Text>
            </View>
            <TextField
              label="Institution name"
              value={institutionName}
              onChangeText={setInstitutionName}
              editable={!locked && !!profile}
              maxLength={255}
              hint="This name is used for issued certificates and is stored in the CertifyVault database."
            />
          </View>

          <View style={s.saveRow}>
            <Button label="Save changes" icon="save-outline" disabled={locked || !profile} onPress={openSave} />
            <Button label="Reset" icon="refresh" variant="outline" disabled={locked || !profile} onPress={() => setModal('reset')} />
          </View>
        </View>

        {/* Account security */}
        <View style={s.panel}>
          <Text style={s.panelTitle}>Account security</Text>
          <Text style={s.panelSub}>Basic protections for your issuer account.</Text>
          <View style={{ gap: 8, marginTop: 16 }}>
            <SecurityRow
              icon="shield-checkmark-outline"
              title="Two-factor authentication"
              subtitle={twoFactorEnabled ? 'Enabled on your account' : 'Not enabled'}
              onManage={() => void manageAccount()}
            />
            <SecurityRow icon="key-outline" title="Password" subtitle="Manage your password securely" onManage={() => void manageAccount()} />
          </View>
        </View>

        {/* Log out of all devices */}
        <View style={[s.panel, { padding: 12 }]}>
          <View style={s.dangerBox}>
            <View style={s.dangerIcon}><Ionicons name="log-out-outline" size={16} color="#DC2626" /></View>
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={[s.rowTitle, { color: '#B91C1C' }]}>Log out of all devices</Text>
              <Text style={[s.rowSub, { color: '#DC2626' }]}>Ends every active session, including this one</Text>
            </View>
            <Button small variant="dangerOutline" label="Log out all" disabled={saving} onPress={() => setModal('logout')} />
          </View>
        </View>
      </HolderScreen>

      <ConfirmModal
        visible={!!copy}
        title={copy?.title ?? ''}
        message={copy?.body ?? ''}
        confirmLabel={copy?.confirmLabel ?? ''}
        destructive={!!copy?.danger}
        icon={copy?.icon}
        busy={saving}
        onCancel={() => !saving && setModal(null)}
        onConfirm={() => void confirm()}
      />
      <Dialog visible={accountInfo} onClose={() => setAccountInfo(false)} title="Couldn’t open account page" subtitle="Email, password and two-factor settings">
        <Text style={s.body}>Your account page couldn’t be opened on this device. You can change your email, password and two-factor authentication from Settings on the CertifyVault website.</Text>
        <Button label="Got it" onPress={() => setAccountInfo(false)} />
      </Dialog>
    </View>
  )
}

function SecurityRow({ icon, title, subtitle, onManage }: { icon: IconName; title: string; subtitle: string; onManage: () => void }) {
  return (
    <Pressable
      onPress={onManage}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${subtitle}. Manage`}
      style={({ pressed }) => [s.securityRow, pressed && { backgroundColor: H.softBlue }]}
    >
      <View style={s.rowIcon}><Ionicons name={icon} size={16} color="#5B647A" /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub}>{subtitle}</Text>
      </View>
      <Text style={s.link}>Manage</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  panel: { borderRadius: 22, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', padding: 20, ...cardShadow },
  eyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 2.4, color: '#0284C7' },
  headerTitle: { marginTop: 4, fontSize: 23, fontWeight: '700', color: '#0F172A', letterSpacing: -0.3 },
  headerSub: { marginTop: 4, fontSize: 14, color: '#475569', lineHeight: 20 },
  toast: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  toastSuccess: { borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' },
  toastInfo: { borderColor: '#BAE6FD', backgroundColor: '#F0F9FF' },
  toastText: { flex: 1, fontSize: 13.5, fontWeight: '500' },
  panelTitle: { fontSize: 16, fontWeight: '600', color: '#0F172A' },
  panelSub: { marginTop: 2, fontSize: 13.5, color: '#64748B' },
  body: { fontSize: 14, color: H.text2, lineHeight: 20 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginVertical: 18 },
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', elevation: 4, shadowColor: H.brand, shadowOpacity: 0.45, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  tiny: { fontSize: 12, color: '#94A0B8', lineHeight: 17 },
  fieldError: { fontSize: 12.5, color: '#BE123C' },
  link: { fontSize: 13, fontWeight: '600', color: '#0369A1' },
  saveRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E2E8F0' },
  securityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 11, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: '#F7F8FB', padding: 14, minHeight: 60 },
  rowIcon: { width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 13.5, fontWeight: '600', color: '#0F1729' },
  rowSub: { marginTop: 2, fontSize: 12, color: '#5B647A' },
  dangerBox: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FFF1F2', padding: 14, flexWrap: 'wrap' },
  dangerIcon: { width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
})

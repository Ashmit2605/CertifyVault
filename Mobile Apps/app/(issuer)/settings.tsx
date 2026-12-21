/**
 * Issuer Settings (website: /issuerdashboard/settings, which also absorbs the
 * old profile, security and password routes; those mobile routes redirect here).
 */
import { useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { H } from '@/constants/dashboardTheme'
import { useSignOutAndExit } from '@/components/auth/RequireAuth'
import { ConfirmModal, Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, HolderScreen, TextField, useToast, type IconName } from '@/components/dashboard/ui'
import { useIssuerStore } from '@/components/issuer/IssuerStore'

type ModalKind = 'save' | 'reset' | 'logout'

const MODAL_COPY: Record<ModalKind, { title: string; body: string; confirmLabel: string; danger?: boolean }> = {
  save: { title: 'Save changes?', body: 'You’re about to save changes to your profile settings.', confirmLabel: 'Save changes' },
  reset: { title: 'Reset settings?', body: 'This will restore your profile settings to their last saved values. This can’t be undone.', confirmLabel: 'Reset' },
  logout: { title: 'Log out of all devices?', body: 'This immediately ends every active session, including the one you’re using right now.', confirmLabel: 'Log out all', danger: true },
}

const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?'

export default function IssuerSettings() {
  const { settings, saveSettings } = useIssuerStore()
  const signOutAndExit = useSignOutAndExit()
  const [fullName, setFullName] = useState(settings.fullName)
  const [institutionName, setInstitutionName] = useState(settings.institutionName)
  const [modal, setModal] = useState<ModalKind | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [accountInfo, setAccountInfo] = useState(false)
  const [toast, showToast] = useToast()

  const uploadAvatar = async () => {
    setError('')
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 })
    if (result.canceled) return
    const asset = result.assets[0]
    if (asset.mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType)) return setError('Upload a JPG, PNG, or WEBP image.')
    if ((asset.fileSize ?? 0) > 4 * 1024 * 1024) return setError('Profile photos must be 4MB or smaller.')
    setSaving(true)
    setTimeout(() => {
      saveSettings({ avatarUri: asset.uri })
      setSaving(false)
      showToast('Profile photo updated.')
    }, 600)
  }

  const removeAvatar = () => {
    setSaving(true)
    setTimeout(() => {
      saveSettings({ avatarUri: null })
      setSaving(false)
      showToast('Profile photo removed.')
    }, 500)
  }

  const confirm = () => {
    if (!modal || saving) return
    const kind = modal
    if (kind === 'logout') {
      setModal(null)
      void signOutAndExit()
      return
    }
    if (kind === 'save' && !fullName.trim()) {
      setModal(null)
      setError('Enter your full name.')
      return
    }
    setSaving(true)
    setError('')
    setTimeout(() => {
      if (kind === 'save') {
        const trimmed = institutionName.trim()
        saveSettings({ fullName: fullName.trim(), institutionName: trimmed || settings.institutionName })
        setFullName(fullName.trim())
        setInstitutionName(trimmed || settings.institutionName)
        showToast('Your changes have been saved.')
      } else {
        setFullName(settings.fullName)
        setInstitutionName(settings.institutionName)
        showToast('Profile settings reset.')
      }
      setSaving(false)
      setModal(null)
    }, 700)
  }

  const copy = modal ? MODAL_COPY[modal] : null

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <View style={s.headerCard}>
          <Text style={s.eyebrow}>SETTINGS</Text>
          <Text style={s.headerTitle}>Account settings</Text>
          <Text style={s.headerSub}>Manage your profile information and issuer account security.</Text>
        </View>
        {error ? <Banner tone="error">{error}</Banner> : null}

        <View style={s.panel}>
          <Text style={s.panelTitle}>Your profile</Text>
          <Text style={s.panelSub}>Your personal and institution details.</Text>

          <View style={s.avatarRow}>
            <View style={s.avatar}>
              {settings.avatarUri ? <Image source={{ uri: settings.avatarUri }} style={s.avatarImg} accessibilityLabel="Profile photo" /> : <Text style={s.avatarText}>{initials(fullName)}</Text>}
            </View>
            <View style={{ gap: 6, flex: 1 }}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Button small variant="outline" icon="cloud-upload-outline" label="Upload photo" disabled={saving} onPress={() => void uploadAvatar()} />
                <Button small variant="ghost" icon="trash-outline" label="Remove" disabled={saving || !settings.avatarUri} onPress={removeAvatar} />
              </View>
              <Text style={s.tiny}>JPG, PNG or WEBP. Max 4MB.</Text>
            </View>
          </View>

          <View style={{ gap: 14 }}>
            <TextField label="Full name" value={fullName} onChangeText={setFullName} editable={!saving} maxLength={255} />
            <View style={{ gap: 6 }}>
              <TextField label="Email" value={settings.email} editable={false} />
              <Text style={s.tiny}>
                Email changes require verification.{' '}
                <Text style={s.link} onPress={() => setAccountInfo(true)} accessibilityRole="link">Manage email</Text>
              </Text>
            </View>
            <TextField
              label="Institution name"
              value={institutionName}
              onChangeText={setInstitutionName}
              editable={!saving}
              hint="This name is used for issued certificates and is stored in the CertifyVault database."
            />
          </View>

          <View style={s.saveRow}>
            <Button label="Save changes" icon="save-outline" disabled={saving} onPress={() => setModal('save')} />
            <Button label="Reset" icon="refresh" variant="outline" disabled={saving} onPress={() => setModal('reset')} />
          </View>
        </View>

        <View style={s.panel}>
          <Text style={s.panelTitle}>Account security</Text>
          <Text style={s.panelSub}>Basic protections for your issuer account.</Text>
          <View style={{ gap: 10, marginTop: 14 }}>
            <SecurityRow icon="shield-checkmark-outline" title="Two-factor authentication" subtitle={settings.twoFactorEnabled ? 'Enabled on your account' : 'Not enabled'} onManage={() => setAccountInfo(true)} />
            <SecurityRow icon="key-outline" title="Password" subtitle="Manage your password securely" onManage={() => setAccountInfo(true)} />
            <View style={s.dangerBox}>
              <Ionicons name="log-out-outline" size={18} color="#DC2626" />
              <View style={{ flex: 1 }}>
                <Text style={[s.rowTitle, { color: '#B91C1C' }]}>Log out of all devices</Text>
                <Text style={[s.rowSub, { color: '#DC2626' }]}>Ends every active session, including this one</Text>
              </View>
              <Button small variant="danger" label="Log out all" disabled={saving} onPress={() => setModal('logout')} />
            </View>
          </View>
        </View>
      </HolderScreen>

      <ConfirmModal
        visible={!!copy}
        title={copy?.title ?? ''}
        message={copy?.body ?? ''}
        confirmLabel={saving ? 'Saving…' : copy?.confirmLabel ?? ''}
        destructive={!!copy?.danger}
        onCancel={() => !saving && setModal(null)}
        onConfirm={confirm}
      />
      <Dialog visible={accountInfo} onClose={() => setAccountInfo(false)} title="Manage account" subtitle="Email, password and two-factor settings">
        <Text style={s.body}>On the website this opens your Clerk account page, where you can change your email, password and two-factor authentication.</Text>
        <Text style={s.body}>In the mobile app this page will open here once account management is connected. Until then, use the CertifyVault website to make these changes.</Text>
        <Button label="Got it" onPress={() => setAccountInfo(false)} />
      </Dialog>
      {toast}
    </View>
  )
}

function SecurityRow({ icon, title, subtitle, onManage }: { icon: IconName; title: string; subtitle: string; onManage: () => void }) {
  return (
    <Pressable onPress={onManage} accessibilityRole="button" style={({ pressed }) => [s.securityRow, pressed && { backgroundColor: H.softBlue }]}>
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
  headerCard: { borderRadius: 20, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: '#FFFFFF', paddingHorizontal: 20, paddingVertical: 16 },
  eyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 2.4, color: H.brand },
  headerTitle: { marginTop: 4, fontSize: 23, fontWeight: '700', color: '#0F1729', letterSpacing: -0.3 },
  headerSub: { marginTop: 4, fontSize: 14, color: '#5B647A' },
  panel: { borderRadius: 20, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: '#FFFFFF', padding: 18 },
  panelTitle: { fontSize: 16, fontWeight: '700', color: '#0F1729' },
  panelSub: { marginTop: 2, fontSize: 13.5, color: '#5B647A' },
  body: { fontSize: 14, color: H.text2, lineHeight: 20 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginVertical: 18 },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: H.brand, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  tiny: { fontSize: 12, color: '#8A93A8', lineHeight: 17 },
  link: { fontSize: 13, fontWeight: '600', color: H.brand },
  saveRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E6E9F0' },
  securityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: '#F7F8FB', padding: 14 },
  rowIcon: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: '#E6E9F0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 13.5, fontWeight: '600', color: '#0F1729' },
  rowSub: { marginTop: 2, fontSize: 12, color: '#5B647A' },
  dangerBox: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2', padding: 14, flexWrap: 'wrap' },
})

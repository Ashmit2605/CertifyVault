/**
 * Verifier profile (website: /verifierdashboard/settings). Name, photo and
 * notification changes stay in local state; email and the starting name come
 * from the signed-in account that RequireAuth already loaded.
 */
import { useEffect, useRef, useState } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { LinearGradient } from 'expo-linear-gradient'
import { H } from '@/constants/dashboardTheme'
import { useCurrentProfile } from '@/components/auth/RequireAuth'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, HolderScreen, TextField } from '@/components/dashboard/ui'
import { Heading, Panel, v } from '@/components/verifier/ui'
import { useVerifierStore } from '@/components/verifier/VerifierStore'
import { openAccountPortal } from '@/lib/auth/accountPortal'

const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

function PreferenceToggle({ title, description, checked, onChange }: { title: string; description: string; checked: boolean; onChange: () => void }) {
  return (
    <Pressable
      onPress={onChange}
      accessibilityRole="switch"
      accessibilityState={{ checked }}
      accessibilityLabel={title}
      accessibilityHint={description}
      style={({ pressed }) => [v.record, s.toggleRow, pressed && { backgroundColor: H.page }]}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={v.recordTitle}>{title}</Text>
        <Text style={v.small}>{description}</Text>
      </View>
      <View style={[s.track, checked && { backgroundColor: H.brand, alignItems: 'flex-end' }]}>
        <View style={s.knob} />
      </View>
    </Pressable>
  )
}

/** "Saved" marker that hides itself again. */
function useSavedFlag(): [boolean, () => void] {
  const [saved, setSaved] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const flash = () => {
    if (timer.current) clearTimeout(timer.current)
    setSaved(true)
    timer.current = setTimeout(() => setSaved(false), 1800)
  }
  return [saved, flash]
}

function SavedMark() {
  return (
    <View style={s.saved} accessibilityLiveRegion="polite">
      <Ionicons name="checkmark" size={14} color="#047857" />
      <Text style={s.savedText}>Saved</Text>
    </View>
  )
}

export default function VerifierProfile() {
  const { email } = useCurrentProfile()
  const { profile, updateProfile, preferences, togglePreference } = useVerifierStore()
  const [fullName, setFullName] = useState(profile.fullName)
  const [error, setError] = useState('')
  const [accountInfo, setAccountInfo] = useState(false)
  const [profileSaved, flashProfile] = useSavedFlag()
  const [preferencesSaved, flashPreferences] = useSavedFlag()

  const initials = profile.fullName.split(/\s+/).filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase() || '?'

  const saveName = () => {
    const name = fullName.trim().replace(/\s+/g, ' ')
    setFullName(name)
    updateProfile({ fullName: name })
    flashProfile()
  }

  const choosePhoto = async () => {
    setError('')
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 })
      if (picked.canceled) return
      const photo = picked.assets[0]
      if (photo.mimeType && !PHOTO_TYPES.includes(photo.mimeType)) return setError('Choose a JPG, PNG or WEBP image.')
      updateProfile({ avatarUri: photo.uri })
      flashProfile()
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : 'Could not open your photos.')
    }
  }

  const change = (key: keyof typeof preferences) => {
    togglePreference(key)
    flashPreferences()
  }

  return (
    <HolderScreen>
      <Heading eyebrow="Profile" icon="person-outline" title="Your verifier profile" subtitle="Manage your account details and dashboard preferences." />
      {error ? <Banner tone="error">{error}</Banner> : null}

      <View style={s.card}>
        <LinearGradient colors={[H.navy, H.brand]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.cover} />
        <View style={s.cardBody}>
          <View style={s.identity}>
            <View style={s.avatar}>
              {profile.avatarUri
                ? <Image source={{ uri: profile.avatarUri }} style={s.photo} accessibilityLabel="Profile" />
                : <Text style={s.initials}>{initials}</Text>}
            </View>
            <View style={s.badge}>
              <Ionicons name="shield-checkmark-outline" size={14} color="#047857" />
              <Text style={s.savedText}>Verifier account</Text>
            </View>
          </View>

          <TextField label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" maxLength={200} />
          <View style={s.email}>
            <Ionicons name="mail-outline" size={15} color={H.navMuted} />
            <Text style={[v.body, { flex: 1 }]}>{email}</Text>
            {profileSaved ? <SavedMark /> : null}
          </View>

          <View style={s.actions}>
            <Button label="Save" disabled={!fullName.trim()} onPress={saveName} style={s.action} />
            <Button label="Photo" variant="outline" onPress={() => void choosePhoto()} style={s.action} />
            <Button label="Security" variant="outline" onPress={() => void openAccountPortal().then(opened => { if (!opened) setAccountInfo(true) })} style={s.action} />
          </View>
          {profile.avatarUri ? <Button label="Remove photo" variant="dangerOutline" onPress={() => { updateProfile({ avatarUri: null }); flashProfile() }} /> : null}

          <View style={s.fact}>
            <Text style={s.factLabel}>Account role</Text>
            <Text style={s.factValue}>Verifier</Text>
          </View>
          <View style={s.fact}>
            <Text style={s.factLabel}>Sign-in provider</Text>
            <Text style={s.factValue}>Secure account</Text>
          </View>
        </View>
      </View>

      <Panel>
        <View style={s.sectionHead}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={v.sectionTitle}>Notifications</Text>
            <Text style={v.small}>Preferences are kept until the app restarts.</Text>
          </View>
          {preferencesSaved ? <SavedMark /> : null}
        </View>
        <PreferenceToggle
          title="Verification alerts"
          description="Show updates about certificates you verify."
          checked={preferences.verificationAlerts}
          onChange={() => change('verificationAlerts')}
        />
        <PreferenceToggle
          title="Product updates"
          description="Receive occasional updates about CertifyVault."
          checked={preferences.emailUpdates}
          onChange={() => change('emailUpdates')}
        />
        <View style={s.note}>
          <Ionicons name="notifications-outline" size={15} color="#1E40AF" />
          <Text style={s.noteText}>
            Name, photo and notification changes here stay in the app for now; they do not change your account or contact the server.
          </Text>
        </View>
      </Panel>

      <Dialog visible={accountInfo} onClose={() => setAccountInfo(false)} title="Couldn’t open account page" subtitle="Email, password and two-factor settings">
        <Text style={v.body}>
          Your account page couldn’t be opened on this device. You can manage sign-in security from Profile on the CertifyVault website.
        </Text>
        <Button label="Got it" onPress={() => setAccountInfo(false)} />
      </Dialog>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  card: { overflow: 'hidden', borderRadius: 24, borderWidth: 1, borderColor: H.border, backgroundColor: '#FFFFFF' },
  cover: { height: 96 },
  cardBody: { paddingHorizontal: 18, paddingBottom: 20, gap: 14 },
  identity: { marginTop: -36, gap: 12, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  avatar: { width: 72, height: 72, borderRadius: 16, borderWidth: 4, borderColor: '#FFFFFF', backgroundColor: H.soft, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  initials: { fontSize: 20, fontWeight: '800', color: H.brand },
  badge: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, backgroundColor: '#ECFDF5', paddingHorizontal: 12, paddingVertical: 6 },
  email: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexGrow: 1, flexBasis: 88, paddingHorizontal: 8 },
  fact: { gap: 4, borderRadius: 16, backgroundColor: H.page, padding: 14 },
  factLabel: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', color: H.navMuted },
  factValue: { fontSize: 15, fontWeight: '700', color: H.navy },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  savedText: { fontSize: 12, fontWeight: '700', color: '#047857' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  track: { width: 44, height: 24, borderRadius: 12, padding: 4, backgroundColor: '#CBD2E2', alignItems: 'flex-start' },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#FFFFFF' },
  note: { flexDirection: 'row', gap: 8, borderRadius: 12, backgroundColor: '#EFF6FF', padding: 12 },
  noteText: { flex: 1, fontSize: 12, lineHeight: 18, color: '#1E40AF' },
})

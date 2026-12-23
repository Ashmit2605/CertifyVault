/**
 * Verifier Settings (website: VerifierDashComponents/VerifierProfilePage.tsx at
 * /verifierdashboard/settings). The file keeps the `profile` route name used by
 * the existing navigation.
 *
 * Backed by the same endpoints as the website (GET /settings, PATCH
 * /settings/profile, PUT and DELETE /settings/avatar), so changes appear on
 * both. The backend picks the account from the session token; no user id is
 * ever sent. Email, password and two-factor are managed on Clerk's hosted
 * account page, the mobile stand-in for the website's openUserProfile().
 */
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { LinearGradient } from 'expo-linear-gradient'
import { H } from '@/constants/dashboardTheme'
import { SESSION_EXPIRED_MESSAGE, useSignOutAndExit } from '@/components/auth/RequireAuth'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, HolderScreen, LinkButton, TextField } from '@/components/dashboard/ui'
import { Heading, Panel, v } from '@/components/verifier/ui'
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
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import { openAccountPortal } from '@/lib/auth/accountPortal'
import { isUnauthorized } from '@/lib/auth/api'

type Action = 'save' | 'upload' | 'remove'

/** The backend stores names with single spaces, so compare and send them that way. */
const normalizeName = (name: string) => name.trim().replace(/\s+/g, ' ')

export default function VerifierSettings() {
  const requireToken = useApiToken()
  const signOutAndExit = useSignOutAndExit()

  /** Runs a settings request; an expired or revoked session returns the user to sign-in. */
  const withSession = async <T,>(request: () => Promise<T>): Promise<T> => {
    try {
      return await request()
    } catch (requestError) {
      if (isUnauthorized(requestError)) void signOutAndExit(SESSION_EXPIRED_MESSAGE)
      throw requestError
    }
  }

  const { data: profile, setData: setProfile, loading, error: loadError, reload } = useApiQuery(
    token => withSession(() => getSettings(token)),
    'Could not load profile.',
  )
  const [fullName, setFullName] = useState('')
  const [nameError, setNameError] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [action, setAction] = useState<Action | null>(null)
  const [accountInfo, setAccountInfo] = useState(false)
  // Set synchronously, so a second tap before the next render can't submit twice.
  const busy = useRef(false)
  // Last name loaded into the field, to tell whether the user has unsaved edits.
  const loadedName = useRef<string | null>(null)

  const locked = !profile || action !== null
  const photo = profile?.avatarData ?? null
  const name = normalizeName(fullName)
  const changed = !!profile && name !== normalizeName(profile.fullName)
  const initials = (profile?.fullName ?? '').split(/\s+/).filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase() || '?'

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

  /** One change at a time, with shared progress, success and error feedback. `work` resolves false if nothing was changed. */
  const run = async (kind: Action, fallback: string, work: () => Promise<boolean>) => {
    if (busy.current) return
    busy.current = true
    setAction(kind)
    setSaved(false)
    setError('')
    try {
      if (await withSession(work)) setSaved(true)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : fallback)
    } finally {
      busy.current = false
      setAction(null)
    }
  }

  const saveName = () => {
    const problem = validateFullName(name)
    setNameError(problem ?? '')
    if (problem) return
    void run('save', 'Could not save profile.', async () => {
      const updated = await updateProfile(await requireToken(), name)
      loadedName.current = updated.fullName
      setFullName(updated.fullName)
      setProfile(updated)
      return true
    })
  }

  const choosePhoto = () => run('upload', 'Could not save profile photo.', async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 })
    if (picked.canceled) return false
    const asset = picked.assets[0]
    const type = (asset.mimeType ?? 'image/jpeg') as AvatarType
    if (!AVATAR_TYPES.includes(type)) throw new Error('Choose a JPG, PNG or WEBP image.')
    if ((asset.fileSize ?? 0) > MAX_AVATAR_BYTES) throw new Error('Profile photos must be 4MB or smaller.')
    const avatarData = await uploadAvatar(await requireToken(), asset.uri, type)
    setProfile(current => (current ? { ...current, avatarData } : current))
    return true
  })

  const removePhoto = () => run('remove', 'Could not remove profile photo.', async () => {
    await removeAvatar(await requireToken())
    setProfile(current => (current ? { ...current, avatarData: null } : current))
    return true
  })

  const manageAccount = () => {
    void openAccountPortal().then(opened => { if (!opened) setAccountInfo(true) })
  }

  return (
    <HolderScreen>
      <Heading eyebrow="Settings" icon="settings-outline" title="Account settings" subtitle="Manage your profile and account security." />
      {error ? <Banner tone="error">{error}</Banner> : null}
      {!profile && !loading && loadError ? (
        <Banner tone="error" action={<LinkButton label="Try again" onPress={() => void reload()} />}>{loadError}</Banner>
      ) : null}

      <View style={s.card}>
        <LinearGradient colors={[H.navy, H.brand]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.cover} />
        <View style={s.cardBody}>
          <View style={s.identity}>
            <View style={s.avatar}>
              {photo
                ? <Image source={{ uri: photo }} style={s.photo} accessibilityLabel="Profile" />
                : <Text style={s.initials}>{initials}</Text>}
            </View>
            <View style={s.badge}>
              <Ionicons name="shield-checkmark-outline" size={14} color="#047857" />
              <Text style={s.savedText}>Verifier account</Text>
            </View>
          </View>

          <View style={{ gap: 4 }}>
            <Text style={v.sectionTitle}>Your profile</Text>
            <Text style={v.small}>Manage your CertifyVault account profile.</Text>
          </View>

          {profile ? (
            <>
              <View style={{ gap: 6 }}>
                <View style={s.actions}>
                  <Button small label="Upload photo" icon="cloud-upload-outline" variant="outline" loading={action === 'upload'} disabled={locked} onPress={() => void choosePhoto()} style={s.action} />
                  <Button small label="Remove" icon="trash-outline" variant="dangerOutline" loading={action === 'remove'} disabled={locked || !photo} onPress={() => void removePhoto()} style={s.action} />
                </View>
                <Text style={s.hint}>JPG, PNG or WEBP. Max 4MB.</Text>
              </View>

              <TextField
                label="Full name"
                value={fullName}
                onChangeText={value => { setFullName(value); setSaved(false); setNameError('') }}
                editable={!locked}
                error={nameError}
                autoComplete="name"
                autoCapitalize="words"
                maxLength={200}
              />
              <View style={{ gap: 6 }}>
                <TextField label="Email" value={profile.email} editable={false} />
                <Text style={s.hint}>
                  Email changes require verification.{' '}
                  <Text style={s.link} onPress={manageAccount} accessibilityRole="link">Manage email and account</Text>
                </Text>
              </View>

              <Button label={action === 'save' ? 'Saving…' : 'Save changes'} icon="save-outline" loading={action === 'save'} disabled={locked || !changed} onPress={saveName} />
              {saved ? (
                <View style={s.saved} accessibilityLiveRegion="polite">
                  <Ionicons name="checkmark-circle-outline" size={16} color="#047857" />
                  <Text style={s.savedText}>Saved.</Text>
                </View>
              ) : null}
            </>
          ) : loading ? (
            <View style={s.loading}><ActivityIndicator color={H.brand} accessibilityLabel="Loading profile" /></View>
          ) : null}
        </View>
      </View>

      <Panel>
        <View style={{ gap: 4 }}>
          <Text style={v.sectionTitle}>Security</Text>
          <Text style={v.small}>Manage your sign-in security and verifier account.</Text>
        </View>
        <Pressable
          onPress={manageAccount}
          accessibilityRole="button"
          accessibilityLabel="Manage password and two-factor authentication"
          style={({ pressed }) => [v.record, s.securityRow, pressed && { backgroundColor: H.page }]}
        >
          <View style={s.securityIcon}><Ionicons name="shield-checkmark-outline" size={18} color={H.brand} /></View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={v.recordTitle}>Password and two-factor authentication</Text>
            <Text style={v.small}>Manage secure sign-in settings through your account provider.</Text>
          </View>
          <Text style={[s.link, { fontSize: 13 }]}>Manage</Text>
        </Pressable>
        <View style={s.fact}>
          <Text style={s.factLabel}>Account role</Text>
          <Text style={s.factValue}>Verifier</Text>
        </View>
        <View style={s.fact}>
          <Text style={s.factLabel}>Sign-in provider</Text>
          <Text style={s.factValue}>Secure account</Text>
        </View>
      </Panel>

      <Dialog visible={accountInfo} onClose={() => setAccountInfo(false)} title="Couldn’t open account page" subtitle="Email, password and two-factor settings">
        <Text style={v.body}>
          Your account page couldn’t be opened on this device. You can change your email, password and two-factor authentication from Settings on the CertifyVault website.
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
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexGrow: 1, flexBasis: 88, paddingHorizontal: 8 },
  fact: { gap: 4, borderRadius: 16, backgroundColor: H.page, padding: 14 },
  factLabel: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', color: H.navMuted },
  factValue: { fontSize: 15, fontWeight: '700', color: H.navy },
  loading: { minHeight: 88, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 12, lineHeight: 18, color: H.navMuted },
  link: { fontWeight: '700', color: H.brand },
  securityRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  securityIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: H.softBlue, alignItems: 'center', justifyContent: 'center' },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  savedText: { fontSize: 12, fontWeight: '700', color: '#047857' },
})

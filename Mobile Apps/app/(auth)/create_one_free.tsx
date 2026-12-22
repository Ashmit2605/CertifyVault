/**
 * Native registration — mirrors Website/src/Pages/Signup.tsx.
 *
 * 1. Choose role (issuer / holder / verifier), fill in the same fields as the website.
 * 2. Clerk creates the account and emails a verification code.
 * 3. Once the email is verified and the session is active, POST /api/auth/register
 *    creates the CertifyVault profile with the chosen role.
 * Issuer and verifier accounts start inactive until an administrator approves
 * them (enforced by the backend), exactly as on the website.
 */
import { useEffect, useRef, useState } from 'react'
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView,
  Animated, Easing, KeyboardAvoidingView, Platform, useWindowDimensions,
} from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth, useSignUp, useUser } from '@clerk/expo'
import { Brand } from '@/constants/theme'
import { AuthField, ErrorBanner, PrimaryButton } from '@/components/auth/AuthUI'
import { useSignOutAndExit } from '@/components/auth/RequireAuth'
import {
  dashboardForRole,
  getCurrentUser,
  isAccountInactive,
  isProfileMissing,
  registerUser,
  type AccountRole,
} from '@/lib/auth/api'
import { authErrorMessage, EMAIL_PATTERN } from '@/lib/auth/errors'

type IoniconsName = React.ComponentProps<typeof Ionicons>['name']

/* ─── Same roles as the website ─────────────────────────── */
const roles: { id: AccountRole; icon: IoniconsName; label: string; sub: string; desc: string }[] = [
  { id: 'issuer',   icon: 'business-outline', label: 'Issuer',   sub: 'University / Institution', desc: 'Issue and manage academic certificates at scale.' },
  { id: 'holder',   icon: 'school-outline',   label: 'Holder',   sub: 'Student / Graduate',       desc: 'Store and share your verified credentials securely.' },
  { id: 'verifier', icon: 'search-outline',   label: 'Verifier', sub: 'Employer / Organization',  desc: 'Verify credentials instantly with fraud detection.' },
]

export default function SignUpScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height: winH } = useWindowDimensions()
  const { signUp, fetchStatus } = useSignUp()
  const { getToken, isLoaded: isAuthLoaded, isSignedIn, signOut } = useAuth()
  const { isLoaded: isUserLoaded, user } = useUser()
  const signOutAndExit = useSignOutAndExit()

  /* form state — same fields as the website */
  const [role, setRole] = useState<AccountRole>('holder')
  // null = untouched, so a signed-in Clerk user's names can pre-fill the form (as on the website).
  const [firstNameInput, setFirstName] = useState<string | null>(null)
  const [lastNameInput, setLastName] = useState<string | null>(null)
  const [institution, setInstitution] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const [loading, setLoading] = useState(false)
  const [verificationPending, setVerificationPending] = useState(false)
  const [pendingRegistration, setPendingRegistration] = useState(false)
  const [error, setError] = useState('')
  const [accountNotice, setAccountNotice] = useState('')
  const [done, setDone] = useState<null | { pendingApproval: boolean }>(null)
  const [flowStarted, setFlowStarted] = useState(false)

  const roleData = roles.find(r => r.id === role)!
  const firstName = firstNameInput ?? (isSignedIn && isUserLoaded ? user?.firstName ?? '' : '')
  const lastName = lastNameInput ?? (isSignedIn && isUserLoaded ? user?.lastName ?? '' : '')
  // Signed in without a profile (e.g. Google sign-in): only the profile fields are needed.
  const completingSignedIn = isSignedIn === true && !verificationPending && !flowStarted

  // Already signed in when the screen opens: if a profile exists, go to its
  // dashboard; if it is missing, stay here so registration can be completed.
  useEffect(() => {
    if (!isAuthLoaded || !isSignedIn || flowStarted) return
    let active = true
    void (async () => {
      try {
        const token = await getToken()
        if (!token) throw new Error('Unable to verify your signed-in account.')
        const profile = await getCurrentUser(token)
        if (!active || flowStarted) return
        const target = dashboardForRole(profile.role)
        router.replace(target ?? '/(auth)/auth-callback')
      } catch (err) {
        if (!active || flowStarted) return
        if (isProfileMissing(err)) return
        setAccountNotice(
          isAccountInactive(err)
            ? 'Your account is inactive. Please contact an administrator for activation.'
            : authErrorMessage(err, 'Unable to verify your account. Please try again.'),
        )
      }
    })()
    return () => {
      active = false
    }
  }, [flowStarted, getToken, isAuthLoaded, isSignedIn, router])

  // Once the Clerk session is active, create the CertifyVault profile.
  useEffect(() => {
    if (!pendingRegistration || !isSignedIn || !isUserLoaded) return

    let active = true
    void (async () => {
      try {
        const token = await getToken()
        if (!token) throw new Error('Unable to establish a secure session. Please sign in again.')
        const profile = await registerUser(token, role, role === 'issuer' ? institution.trim() : undefined)
        if (!active) return
        if (!profile.isActive) {
          // Matches the website: pending accounts are signed out until approved.
          setDone({ pendingApproval: true })
          await signOut().catch(() => undefined)
          return
        }
        setDone({ pendingApproval: false })
      } catch (err) {
        if (active) setError(authErrorMessage(err, 'Unable to save your account profile. Please try again.'))
      } finally {
        if (active) setPendingRegistration(false)
      }
    })()

    return () => {
      active = false
    }
  }, [getToken, institution, isSignedIn, isUserLoaded, pendingRegistration, role, signOut])

  const fieldErrors = {
    firstName:   firstName.trim() ? '' : 'Required',
    lastName:    lastName.trim() ? '' : 'Required',
    institution: role !== 'issuer' || institution.trim() ? '' : 'Required',
    email:       completingSignedIn || EMAIL_PATTERN.test(email.trim()) ? '' : 'Enter a valid email',
    password:    completingSignedIn || password.length >= 8 ? '' : 'Min. 8 characters',
  }
  const hasErrors = Object.values(fieldErrors).some(Boolean)

  const finalizeAndRegister = async () => {
    const { error: finalizeError } = await signUp.finalize()
    if (finalizeError) {
      setError(authErrorMessage(finalizeError, 'Your account session was not created. Please try again.'))
      return
    }
    setPendingRegistration(true)
  }

  const handleSubmit = async () => {
    setError('')
    if (verificationPending) return handleVerify()

    setShowErrors(true)
    if (hasErrors || loading) return
    if (!isAuthLoaded) {
      setError('Authentication is still loading. Please try again.')
      return
    }

    setLoading(true)
    try {
      if (completingSignedIn) {
        if (!user) throw new Error('Your account session was not created. Please try again.')
        setFlowStarted(true)
        await user.update({ firstName: firstName.trim(), lastName: lastName.trim() })
        setPendingRegistration(true)
        return
      }

      setFlowStarted(true)
      const { error: signUpError } = await signUp.password({
        emailAddress: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      })
      if (signUpError) {
        setFlowStarted(false)
        setError(authErrorMessage(signUpError, 'Unable to create your account. Please try again.'))
        return
      }

      if (signUp.status === 'complete') {
        await finalizeAndRegister()
        return
      }

      if (signUp.unverifiedFields.includes('email_address')) {
        const { error: sendError } = await signUp.verifications.sendEmailCode()
        if (sendError) {
          setError(authErrorMessage(sendError, 'Unable to send the verification code.'))
          return
        }
        setVerificationPending(true)
        return
      }

      setError('Some account details are still required. Please complete registration on the website.')
    } catch (err) {
      setError(authErrorMessage(err, 'Unable to create your account. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  const handleVerify = async () => {
    if (!code.trim()) {
      setError('Enter the code sent to your email.')
      return
    }
    setLoading(true)
    try {
      const { error: verifyError } = await signUp.verifications.verifyEmailCode({ code: code.trim() })
      if (verifyError) {
        setError(authErrorMessage(verifyError, 'Email verification is not complete. Check the code and try again.'))
        return
      }
      if (signUp.status !== 'complete') {
        setError('Email verification is not complete. Check the code and try again.')
        return
      }
      await finalizeAndRegister()
    } catch (err) {
      setError(authErrorMessage(err, 'Email verification is not complete. Check the code and try again.'))
    } finally {
      setLoading(false)
    }
  }

  const resendCode = async () => {
    setError('')
    const { error: sendError } = await signUp.verifications.sendEmailCode()
    if (sendError) setError(authErrorMessage(sendError, 'Unable to resend the code.'))
  }

  const handleBack = async () => {
    if (verificationPending) {
      await signUp.reset()
      setFlowStarted(false)
      setVerificationPending(false)
      setCode('')
      setError('')
      return
    }
    if (router.canGoBack()) router.back()
    else router.replace('/(auth)/sign-in')
  }

  const busy = loading || pendingRegistration || fetchStatus === 'fetching'
  const buttonLabel = verificationPending ? 'Verify email' : 'Create Account'
  const loadingLabel = pendingRegistration
    ? 'Saving account...'
    : verificationPending
      ? 'Verifying email...'
      : 'Creating account...'

  /* card grows to fill the screen when the page opens */
  const topH = insets.top + 76
  const fullH = winH - topH
  const grow = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(grow, {
      toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start()
  }, [grow])
  const cardH          = grow.interpolate({ inputRange: [0, 1],   outputRange: [winH * 0.38, fullH] })
  const contentOpacity = grow.interpolate({ inputRange: [0.4, 1], outputRange: [0, 1], extrapolate: 'clamp' })

  const pendingApproval = done?.pendingApproval ?? false
  const dashboard = dashboardForRole(role)

  return (
    <View style={s.root}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

        {/* Top bar */}
        <View style={[s.top, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={() => void handleBack()} style={s.backBtn} hitSlop={10} accessibilityLabel="Back" disabled={!!done}>
            <Ionicons name="arrow-back" size={18} color="white" style={{ opacity: done ? 0.3 : 1 }} />
          </TouchableOpacity>
          <View style={s.brandRow}>
            <View style={s.brandIcon}>
              <Ionicons name="shield-checkmark" size={14} color="white" />
            </View>
            <Text style={s.brandText}>CertifyVault</Text>
          </View>
          <View style={{ width: 36 }} />
        </View>

        {/* Big card */}
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Animated.View style={[s.card, { height: cardH, maxHeight: '100%' }]}>
            <Animated.View style={{ flex: 1, opacity: contentOpacity }}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[s.cardContent, { paddingBottom: insets.bottom + 28 }]}
              >
                {done ? (
                  /* ── Success ── */
                  <View style={s.successWrap}>
                    <View style={s.successCircle}>
                      <Ionicons name="checkmark" size={30} color={Brand.success} />
                    </View>
                    <Text style={s.title}>Account created!</Text>
                    <Text style={[s.sub, { textAlign: 'center' }]}>
                      {pendingApproval
                        ? `Your ${roleData.label.toLowerCase()} account is pending administrator approval. You can access your dashboard once it is activated.`
                        : `Welcome to CertifyVault. Your ${roleData.label.toLowerCase()} account is ready.`}
                    </Text>

                    <View style={s.successRole}>
                      <View style={s.roleIconBoxSm}>
                        <Ionicons name={roleData.icon} size={16} color={Brand.blue} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.roleLabel}>{roleData.label} Account</Text>
                        <Text style={s.roleSub}>{roleData.sub}</Text>
                      </View>
                      <View style={[s.activePill, pendingApproval && s.pendingPill]}>
                        <Text style={[s.activeText, pendingApproval && s.pendingText]}>
                          {pendingApproval ? 'Pending approval' : 'Active'}
                        </Text>
                      </View>
                    </View>

                    <View style={{ alignSelf: 'stretch', marginTop: 16 }}>
                      <PrimaryButton
                        label={pendingApproval ? 'Return to sign in' : 'Go to Dashboard'}
                        icon="chevron-forward"
                        iconPosition="right"
                        onPress={() =>
                          router.replace(pendingApproval || !dashboard ? '/(auth)/sign-in' : dashboard)
                        }
                      />
                    </View>
                  </View>
                ) : (
                  <>
                    {accountNotice ? (
                      <View style={{ marginBottom: 16 }}>
                        <ErrorBanner tone="warning" message={accountNotice} />
                      </View>
                    ) : null}

                    <Text style={s.title}>{verificationPending ? 'Verify your email' : 'Create your account'}</Text>
                    <Text style={s.sub}>
                      {verificationPending
                        ? `Check ${email.trim()} for your verification code.`
                        : completingSignedIn
                          ? 'Choose your role and confirm your details to finish setting up.'
                          : 'Choose your role and fill in your details.'}
                    </Text>

                    {verificationPending ? (
                      <View style={s.form}>
                        <View style={{ flexDirection: 'row' }}>
                          <AuthField
                            label="Email verification code" icon="keypad-outline"
                            placeholder="Enter the code sent to your email"
                            value={code} onChangeText={setCode}
                            keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
                            returnKeyType="done" onSubmitEditing={() => void handleSubmit()}
                          />
                        </View>
                        <TouchableOpacity onPress={() => void resendCode()} disabled={busy}>
                          <Text style={s.resend}>Resend code</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <>
                        {/* Role */}
                        <Text style={[s.label, { marginTop: 20 }]}>I am a...</Text>
                        <View style={s.roleRow}>
                          {roles.map(r => {
                            const active = r.id === role
                            return (
                              <TouchableOpacity
                                key={r.id}
                                style={[s.roleChip, active && s.roleChipActive]}
                                onPress={() => setRole(r.id)}
                                activeOpacity={0.85}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: active }}
                              >
                                <View style={[s.roleIconBox, active && { backgroundColor: Brand.blue }]}>
                                  <Ionicons name={r.icon} size={16} color={active ? 'white' : Brand.navy} />
                                </View>
                                <Text style={s.roleChipLabel}>{r.label}</Text>
                              </TouchableOpacity>
                            )
                          })}
                        </View>
                        <Text style={s.roleHint}>
                          <Text style={{ color: Brand.blue, fontWeight: '700' }}>{roleData.sub}</Text>
                          {' — '}{roleData.desc}
                        </Text>
                        {role !== 'holder' ? (
                          <Text style={s.approvalHint}>
                            {roleData.label} accounts are activated by an administrator after registration.
                          </Text>
                        ) : null}

                        {/* Details */}
                        <View style={s.form}>
                          <View style={s.twoCol}>
                            <AuthField
                              label="First name" icon="person-outline" placeholder="First"
                              value={firstName} onChangeText={setFirstName}
                              autoCapitalize="words" autoComplete="given-name" textContentType="givenName"
                              error={showErrors ? fieldErrors.firstName : ''}
                            />
                            <AuthField
                              label="Last name" icon="person-outline" placeholder="Last"
                              value={lastName} onChangeText={setLastName}
                              autoCapitalize="words" autoComplete="family-name" textContentType="familyName"
                              error={showErrors ? fieldErrors.lastName : ''}
                            />
                          </View>

                          {role === 'issuer' && (
                            <View style={{ flexDirection: 'row' }}>
                              <AuthField
                                label="Institution name" icon="business-outline" placeholder="ABC University"
                                value={institution} onChangeText={setInstitution}
                                autoCapitalize="words" maxLength={255}
                                error={showErrors ? fieldErrors.institution : ''}
                              />
                            </View>
                          )}

                          {!completingSignedIn && (
                            <>
                              <View style={{ flexDirection: 'row' }}>
                                <AuthField
                                  label="Email address" icon="mail-outline"
                                  placeholder={role === 'issuer' ? 'admin@institution.edu' : 'you@email.com'}
                                  value={email} onChangeText={setEmail}
                                  keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
                                  autoComplete="email" textContentType="emailAddress"
                                  error={showErrors ? fieldErrors.email : ''}
                                />
                              </View>

                              <View style={{ flexDirection: 'row' }}>
                                <AuthField
                                  label="Password" icon="lock-closed-outline" placeholder="Min. 8 characters" secure
                                  value={password} onChangeText={setPassword}
                                  autoCapitalize="none" autoCorrect={false}
                                  autoComplete="new-password" textContentType="newPassword"
                                  error={showErrors ? fieldErrors.password : ''}
                                />
                              </View>
                            </>
                          )}
                        </View>

                        <Text style={s.terms}>
                          By creating an account you agree to our{' '}
                          <Text style={s.termsLink}>Terms</Text> and{' '}
                          <Text style={s.termsLink}>Privacy Policy</Text>.
                        </Text>
                      </>
                    )}

                    {error ? (
                      <View style={{ marginTop: 16 }}>
                        <ErrorBanner message={error} />
                      </View>
                    ) : null}

                    {/* Required by Clerk bot protection on sign-up screens */}
                    <View nativeID="clerk-captcha" />

                    <View style={{ marginTop: 16 }}>
                      <PrimaryButton
                        label={buttonLabel}
                        loadingLabel={loadingLabel}
                        icon="arrow-forward"
                        iconPosition="right"
                        loading={busy}
                        onPress={() => void handleSubmit()}
                      />
                    </View>

                    {completingSignedIn ? (
                      <Text style={s.signinRow}>
                        Wrong account?{' '}
                        <Text style={s.signinLink} onPress={() => void signOutAndExit()}>Sign out</Text>
                      </Text>
                    ) : (
                      <Text style={s.signinRow}>
                        Already have an account?{' '}
                        <Text style={s.signinLink} onPress={() => router.replace('/(auth)/sign-in')}>Sign in</Text>
                      </Text>
                    )}
                  </>
                )}
              </ScrollView>
            </Animated.View>
          </Animated.View>
        </View>

      </KeyboardAvoidingView>
    </View>
  )
}

const s = StyleSheet.create({
  root:  { flex: 1, backgroundColor: Brand.navy },

  // Top bar
  top:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 16 },
  backBtn:   { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  brandRow:  { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandIcon: { width: 24, height: 24, borderRadius: 7, backgroundColor: Brand.blue, alignItems: 'center', justifyContent: 'center' },
  brandText: { fontSize: 17, fontWeight: '800', color: 'white', letterSpacing: -0.2 },

  // Card
  card:        { backgroundColor: Brand.bg, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden' },
  cardContent: { paddingHorizontal: 24, paddingTop: 28 },
  title:       { fontSize: 24, fontWeight: '800', color: Brand.navy, letterSpacing: -0.4 },
  sub:         { marginTop: 6, fontSize: 13, color: Brand.navy, opacity: 0.5, lineHeight: 20 },

  // Roles
  label:         { fontSize: 12, fontWeight: '600', color: Brand.navy, opacity: 0.6, marginBottom: 6 },
  roleRow:       { flexDirection: 'row', gap: 10 },
  roleChip:      { flex: 1, alignItems: 'center', gap: 8, paddingVertical: 12, borderRadius: 16, borderWidth: 1.5, borderColor: Brand.bg5, backgroundColor: 'white' },
  roleChipActive:{ borderColor: Brand.blue, backgroundColor: Brand.lightBlue },
  roleIconBox:   { width: 34, height: 34, borderRadius: 10, backgroundColor: Brand.bg2, alignItems: 'center', justifyContent: 'center' },
  roleChipLabel: { fontSize: 13, fontWeight: '700', color: Brand.navy },
  roleHint:      { marginTop: 10, fontSize: 12, color: Brand.navy, opacity: 0.6, lineHeight: 18 },
  approvalHint:  { marginTop: 6, fontSize: 11, color: '#B45309', lineHeight: 16 },

  // Form
  form:   { marginTop: 20, gap: 14 },
  twoCol: { flexDirection: 'row', gap: 12 },
  resend: { textAlign: 'center', fontSize: 13, fontWeight: '700', color: Brand.blue },

  // Terms / footer
  terms:     { marginTop: 16, fontSize: 12, color: Brand.navy, opacity: 0.5, lineHeight: 18 },
  termsLink: { color: Brand.blue, fontWeight: '700' },
  signinRow: { marginTop: 18, fontSize: 13, color: Brand.navy, opacity: 0.6, textAlign: 'center' },
  signinLink:{ color: Brand.blue, fontWeight: '700' },

  // Success
  successWrap:   { alignItems: 'center', paddingTop: 16 },
  successCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(22,163,74,0.1)', alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  successRole:   { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 24, padding: 14, borderRadius: 16, backgroundColor: Brand.lightBlue },
  roleIconBoxSm: { width: 36, height: 36, borderRadius: 10, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  roleLabel:     { fontSize: 14, fontWeight: '700', color: Brand.navy },
  roleSub:       { fontSize: 12, color: Brand.navy, opacity: 0.5 },
  activePill:    { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: 'rgba(22,163,74,0.12)' },
  activeText:    { fontSize: 11, fontWeight: '700', color: Brand.success },
  pendingPill:   { backgroundColor: 'rgba(245,158,11,0.12)' },
  pendingText:   { color: '#B45309' },
})

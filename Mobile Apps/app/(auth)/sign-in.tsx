/**
 * Native sign-in — mirrors Website/src/Pages/Login.tsx.
 *
 * Email + password through Clerk (same instance and users as the website),
 * plus "Continue with Google". The role is NOT chosen here: after sign-in the
 * backend profile decides which dashboard opens (see auth-callback).
 */
import { useRef, useState, type ComponentRef } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { useAuth, useSignIn, useSSO } from '@clerk/expo'
import { Brand } from '@/constants/theme'
import { AuthField, ErrorBanner, PrimaryButton, SecondaryButton } from '@/components/auth/AuthUI'
import { authErrorMessage, EMAIL_PATTERN } from '@/lib/auth/errors'

type SecondFactor = 'email_code' | 'phone_code' | 'totp' | 'backup_code'

const secondFactorCopy: Record<SecondFactor, string> = {
  email_code: 'Enter the verification code sent to your email.',
  phone_code: 'Enter the verification code sent to your phone.',
  totp: 'Enter the 6-digit code from your authenticator app.',
  backup_code: 'Enter one of your backup codes.',
}

export default function SignInScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ authError?: string }>()
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth()
  const { signIn } = useSignIn()
  const { startSSOFlow } = useSSO()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [secondFactor, setSecondFactor] = useState<SecondFactor | null>(null)
  const [error, setError] = useState(typeof params.authError === 'string' ? params.authError : '')
  const [submitting, setSubmitting] = useState(false)
  const [ssoLoading, setSsoLoading] = useState(false)

  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null)
  // Set synchronously so a second tap (or Enter + tap) that lands before the
  // re-render that disables the button cannot start a second request.
  const inFlight = useRef(false)

  // Only this screen's own requests lock the form. Clerk's fetchStatus also
  // turns 'fetching' for background refreshes, which used to disable the
  // buttons at random and swallow taps.
  const busy = submitting || ssoLoading

  // The single place that leaves this screen once a session exists: a restored
  // session on open, and every successful sign-in (password, second factor,
  // Google) once its request has finished. Navigating imperatively as well
  // replaced the route twice and loaded the profile twice.
  if (isAuthLoaded && isSignedIn && !submitting && !ssoLoading) {
    return <Redirect href="/(auth)/auth-callback" />
  }

  /** Runs one auth request at a time; errors become the banner, the form stays as typed. */
  const runExclusive = async (
    task: () => Promise<unknown>,
    setLoading: (v: boolean) => void,
    fallback: string,
  ) => {
    if (inFlight.current) return
    inFlight.current = true
    setLoading(true)
    try {
      await task()
    } catch (err) {
      setError(authErrorMessage(err, fallback))
    } finally {
      inFlight.current = false
      setLoading(false)
    }
  }

  const finishSignIn = async () => {
    const { error: finalizeError } = await signIn.finalize()
    if (finalizeError) {
      setError(authErrorMessage(finalizeError, 'Unable to start your session. Please try again.'))
    }
    // On success isSignedIn turns true and the <Redirect> above takes over.
  }

  const startSecondFactor = async () => {
    const supported = signIn.supportedSecondFactors?.map(f => f.strategy) ?? []
    const pick = (['email_code', 'phone_code', 'totp', 'backup_code'] as const).find(s =>
      supported.includes(s),
    )
    if (!pick) {
      setError('This account requires a verification method that the app does not support. Please sign in on the website.')
      return
    }
    if (pick === 'email_code') {
      const { error: sendError } = await signIn.mfa.sendEmailCode()
      if (sendError) return setError(authErrorMessage(sendError, 'Unable to send a verification code.'))
    } else if (pick === 'phone_code') {
      const { error: sendError } = await signIn.mfa.sendPhoneCode()
      if (sendError) return setError(authErrorMessage(sendError, 'Unable to send a verification code.'))
    }
    setCode('')
    setSecondFactor(pick)
  }

  const handleSubmit = async () => {
    if (inFlight.current) return
    setError('')
    const identifier = email.trim()
    if (!identifier || !password) {
      setError('Enter your email address and password to continue.')
      return
    }
    if (!EMAIL_PATTERN.test(identifier)) {
      setError('Enter a valid email address.')
      return
    }
    if (!isAuthLoaded) {
      setError('Authentication is still loading. Please try again.')
      return
    }

    await runExclusive(
      async () => {
        const { error: signInError } = await signIn.password({ identifier, password })
        if (signInError) {
          setError(authErrorMessage(signInError, 'Unable to sign in. Please try again.'))
          return
        }
        if (signIn.status === 'complete') {
          await finishSignIn()
        } else if (signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust') {
          await startSecondFactor()
        } else {
          setError('This account requires additional verification. Please sign in on the website to finish setting it up.')
        }
      },
      setSubmitting,
      'Unable to sign in. Please try again.',
    )
  }

  const handleVerifySecondFactor = async () => {
    if (!secondFactor || inFlight.current) return
    setError('')
    if (!code.trim()) {
      setError('Enter the verification code.')
      return
    }
    await runExclusive(
      async () => {
        const value = { code: code.trim() }
        const { error: verifyError } =
          secondFactor === 'email_code'
            ? await signIn.mfa.verifyEmailCode(value)
            : secondFactor === 'phone_code'
              ? await signIn.mfa.verifyPhoneCode(value)
              : secondFactor === 'totp'
                ? await signIn.mfa.verifyTOTP(value)
                : await signIn.mfa.verifyBackupCode(value)
        if (verifyError) {
          setError(authErrorMessage(verifyError, 'The code could not be verified. Try again.'))
          return
        }
        if (signIn.status === 'complete') await finishSignIn()
        else setError('Verification is not complete. Check the code and try again.')
      },
      setSubmitting,
      'The code could not be verified. Try again.',
    )
  }

  const cancelSecondFactor = async () => {
    await signIn.reset()
    setSecondFactor(null)
    setCode('')
    setError('')
  }

  const handleGoogle = async () => {
    if (inFlight.current) return
    setError('')
    await runExclusive(
      async () => {
        const { createdSessionId, setActive } = await startSSOFlow({ strategy: 'oauth_google' })
        // With a session, the <Redirect> above navigates once this finishes.
        // No session and no error: the user closed the browser. Stay here quietly.
        if (createdSessionId && setActive) await setActive({ session: createdSessionId })
      },
      setSsoLoading,
      'Google sign-in failed. Please try again.',
    )
  }

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.formWrap}>
            <TouchableOpacity
              style={s.backButton}
              onPress={() => (secondFactor ? void cancelSecondFactor() : router.replace('/(tabs)/home'))}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <Ionicons name="arrow-back" size={17} color={Brand.blue} />
              <Text style={s.backButtonText}>{secondFactor ? 'Back' : 'Back to Home'}</Text>
            </TouchableOpacity>

            <View style={s.brandRow}>
              <View style={s.brandIcon}>
                <Ionicons name="shield-checkmark" size={14} color="white" />
              </View>
              <Text style={s.brandText}>CertifyVault</Text>
            </View>

            <Text style={s.heading}>{secondFactor ? 'Verify it’s you' : 'Welcome back'}</Text>
            <Text style={s.subheading}>
              {secondFactor ? secondFactorCopy[secondFactor] : 'Sign in to your CertifyVault account'}
            </Text>

            {error ? (
              <View style={{ marginBottom: 16 }}>
                <ErrorBanner message={error} />
              </View>
            ) : null}

            {secondFactor ? (
              <View style={{ gap: 16 }}>
                <View style={{ flexDirection: 'row' }}>
                  <AuthField
                    label="Verification code"
                    icon="keypad-outline"
                    value={code}
                    onChangeText={setCode}
                    placeholder="Enter the code"
                    keyboardType={secondFactor === 'backup_code' ? 'default' : 'number-pad'}
                    autoComplete="one-time-code"
                    textContentType="oneTimeCode"
                    autoCapitalize="none"
                    returnKeyType="done"
                    onSubmitEditing={() => void handleVerifySecondFactor()}
                  />
                </View>
                <PrimaryButton
                  label="Verify and sign in"
                  loadingLabel="Verifying..."
                  icon="shield-checkmark-outline"
                  loading={submitting}
                  disabled={busy}
                  onPress={() => void handleVerifySecondFactor()}
                />
                {secondFactor === 'email_code' || secondFactor === 'phone_code' ? (
                  <TouchableOpacity
                    onPress={() => {
                      if (inFlight.current) return
                      setError('')
                      void runExclusive(startSecondFactor, setSubmitting, 'Unable to send a verification code.')
                    }}
                    disabled={busy}
                  >
                    <Text style={s.resend}>Resend code</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <>
                <View style={s.fieldGroup}>
                  <AuthField
                    label="Email address"
                    value={email}
                    onChangeText={text => {
                      setEmail(text)
                      if (error) setError('')
                    }}
                    placeholder="you@institution.edu"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                    returnKeyType="next"
                    // Move to the password field without closing the keyboard.
                    submitBehavior="submit"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                  />
                </View>

                <View style={s.fieldGroup}>
                  <AuthField
                    ref={passwordRef}
                    label="Password"
                    secure
                    value={password}
                    onChangeText={text => {
                      setPassword(text)
                      if (error) setError('')
                    }}
                    placeholder="••••••••"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="current-password"
                    textContentType="password"
                    returnKeyType="go"
                    onSubmitEditing={() => void handleSubmit()}
                    right={
                      <TouchableOpacity
                        onPress={() => router.push('/(auth)/forgot-password')}
                        // bottom stays under the label's 6px margin so it never covers the input
                        hitSlop={{ top: 8, bottom: 4, left: 8, right: 8 }}
                        disabled={busy}
                      >
                        <Text style={s.forgotLink}>Forgot password?</Text>
                      </TouchableOpacity>
                    }
                  />
                </View>

                <PrimaryButton
                  label="Sign In Securely"
                  loadingLabel="Signing in..."
                  icon="lock-closed-outline"
                  loading={submitting}
                  disabled={busy}
                  onPress={() => void handleSubmit()}
                />

                <View style={s.divider}>
                  <View style={s.dividerLine} />
                  <Text style={s.dividerText}>or</Text>
                  <View style={s.dividerLine} />
                </View>

                <SecondaryButton
                  label={ssoLoading ? 'Opening Google...' : 'Continue with Google'}
                  onPress={() => void handleGoogle()}
                  disabled={busy}
                >
                  <Ionicons name="logo-google" size={16} color="#4285F4" />
                </SecondaryButton>

                <Text style={s.signupText}>
                  Don&apos;t have an account?{' '}
                  <Text style={s.signupLink} onPress={() => router.push('/(auth)/create_one_free')}>
                    Create one free
                  </Text>
                </Text>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.bg },
  scroll: { flexGrow: 1 },
  formWrap: { padding: 28 },

  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginBottom: 24 },
  backButtonText: { fontSize: 13, fontWeight: '700', color: Brand.blue },

  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 24 },
  brandIcon: { width: 26, height: 26, borderRadius: 8, backgroundColor: Brand.blue, alignItems: 'center', justifyContent: 'center' },
  brandText: { fontSize: 17, fontWeight: '800', color: Brand.navy, letterSpacing: -0.2 },

  heading: { fontSize: 28, fontWeight: '800', color: Brand.navy, letterSpacing: -0.5, marginBottom: 6 },
  subheading: { fontSize: 13, color: Brand.navy, opacity: 0.5, marginBottom: 24, lineHeight: 19 },

  fieldGroup: { flexDirection: 'row', marginBottom: 16 },
  forgotLink: { fontSize: 12, fontWeight: '600', color: Brand.blue },
  resend: { textAlign: 'center', fontSize: 13, fontWeight: '700', color: Brand.blue },

  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 20 },
  dividerLine: { flex: 1, height: 1, backgroundColor: Brand.bg5 },
  dividerText: { fontSize: 11, fontWeight: '500', color: Brand.navy, opacity: 0.35 },

  signupText: { textAlign: 'center', fontSize: 13, color: Brand.navy, opacity: 0.6, marginTop: 20 },
  signupLink: { fontWeight: '700', color: Brand.blue },
})

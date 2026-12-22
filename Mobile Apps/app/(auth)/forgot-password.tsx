/**
 * Native password reset — mirrors Website/src/Pages/ForgotPassword.tsx.
 * email → reset code (Clerk reset_password_email_code) → new password → done.
 * Clerk stores and hashes the password; nothing is kept on the device.
 */
import { useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth, useSignIn } from '@clerk/expo'
import { Brand } from '@/constants/theme'
import { AuthField, ErrorBanner, PrimaryButton } from '@/components/auth/AuthUI'
import { authErrorMessage, EMAIL_PATTERN } from '@/lib/auth/errors'

type Step = 'email' | 'code' | 'password' | 'done'

type IoniconsName = React.ComponentProps<typeof Ionicons>['name']

const stepIcon: Record<Step, IoniconsName> = {
  email: 'mail-outline',
  code: 'keypad-outline',
  password: 'lock-closed-outline',
  done: 'checkmark-circle-outline',
}

export default function ForgotPasswordScreen() {
  const router = useRouter()
  const { isSignedIn } = useAuth()
  const { signIn, fetchStatus } = useSignIn()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const backToSignIn = () => {
    if (router.canGoBack()) router.back()
    else router.replace('/(auth)/sign-in')
  }

  const sendCode = async () => {
    const { error: createError } = await signIn.create({ identifier: email.trim() })
    if (createError) {
      setError(authErrorMessage(createError, 'Unable to send a reset code. Please try again.'))
      return false
    }
    const { error: sendError } = await signIn.resetPasswordEmailCode.sendCode()
    if (sendError) {
      setError(authErrorMessage(sendError, 'Unable to send a reset code. Please try again.'))
      return false
    }
    return true
  }

  const handleSubmit = async () => {
    setError('')

    if (step === 'email') {
      if (!email.trim()) return setError('Enter your email address.')
      if (!EMAIL_PATTERN.test(email.trim())) return setError('Enter a valid email address.')
    } else if (step === 'code') {
      if (!code.trim()) return setError('Enter the code from your email.')
    } else if (step === 'password') {
      if (newPassword.length < 8) return setError('Your new password must be at least 8 characters.')
    }

    setLoading(true)
    try {
      if (step === 'email') {
        if (await sendCode()) setStep('code')
      } else if (step === 'code') {
        const { error: verifyError } = await signIn.resetPasswordEmailCode.verifyCode({ code: code.trim() })
        if (verifyError) {
          setError(authErrorMessage(verifyError, 'The reset code could not be verified. Request a new code and try again.'))
          return
        }
        if (signIn.status !== 'needs_new_password') {
          setError('The reset code could not be verified. Request a new code and try again.')
          return
        }
        setStep('password')
      } else if (step === 'password') {
        const { error: resetError } = await signIn.resetPasswordEmailCode.submitPassword({ password: newPassword })
        if (resetError) {
          setError(authErrorMessage(resetError, 'Unable to reset your password. Please try again.'))
          return
        }
        if (signIn.status === 'complete') {
          // Same as the website: the reset signs the user in.
          await signIn.finalize()
        }
        setNewPassword('')
        setStep('done')
      }
    } catch (err) {
      setError(authErrorMessage(err, 'Unable to reset your password. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  const resend = async () => {
    setError('')
    setLoading(true)
    try {
      await sendCode()
    } finally {
      setLoading(false)
    }
  }

  const changeEmail = async () => {
    await signIn.reset()
    setCode('')
    setError('')
    setStep('email')
  }

  const title = step === 'done' ? 'Password updated' : 'Forgot your password?'
  const subtitle =
    step === 'email'
      ? 'Enter your account email and we’ll send a secure reset code.'
      : step === 'code'
        ? `Enter the verification code sent to ${email.trim()}.`
        : step === 'password'
          ? 'Choose a new password for your account.'
          : 'Your password has been changed securely.'

  const busy = loading || fetchStatus === 'fetching'

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={s.header}>
          <TouchableOpacity onPress={backToSignIn} style={s.backRow} accessibilityRole="button">
            <Ionicons name="arrow-back" size={18} color={Brand.navy} />
            <Text style={s.backText}>Back to sign in</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={s.centerContent} keyboardShouldPersistTaps="handled">
          <View style={s.iconCircle}>
            <Ionicons name={stepIcon[step]} size={28} color={step === 'done' ? Brand.success : Brand.blue} />
          </View>

          <Text style={s.title}>{title}</Text>
          <Text style={s.subtitle}>{subtitle}</Text>

          <View style={s.formBlock}>
            {step === 'email' && (
              <View style={{ flexDirection: 'row' }}>
                <AuthField
                  label="Email address" icon="mail-outline" placeholder="you@institution.edu"
                  value={email} onChangeText={v => { setEmail(v); if (error) setError('') }}
                  keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
                  autoComplete="email" textContentType="emailAddress"
                  returnKeyType="send" onSubmitEditing={() => void handleSubmit()}
                />
              </View>
            )}

            {step === 'code' && (
              <View style={{ flexDirection: 'row' }}>
                <AuthField
                  label="Reset code" icon="keypad-outline" placeholder="Enter the code from your email"
                  value={code} onChangeText={v => { setCode(v); if (error) setError('') }}
                  keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
                  returnKeyType="done" onSubmitEditing={() => void handleSubmit()}
                />
              </View>
            )}

            {step === 'password' && (
              <View style={{ flexDirection: 'row' }}>
                <AuthField
                  label="New password" icon="lock-closed-outline" placeholder="Min. 8 characters" secure
                  value={newPassword} onChangeText={v => { setNewPassword(v); if (error) setError('') }}
                  autoCapitalize="none" autoCorrect={false}
                  autoComplete="new-password" textContentType="newPassword"
                  returnKeyType="done" onSubmitEditing={() => void handleSubmit()}
                />
              </View>
            )}

            {error ? (
              <View style={{ marginTop: 14 }}>
                <ErrorBanner message={error} />
              </View>
            ) : null}

            {step === 'code' && (
              <View style={s.hintBox}>
                <Ionicons name="information-circle-outline" size={16} color={Brand.navy} />
                <Text style={s.hintText}>
                  If an account exists for this address, a secure reset code has been sent. Check your spam folder if it doesn’t arrive.
                </Text>
              </View>
            )}

            <View style={{ marginTop: 20 }}>
              {step === 'done' ? (
                <PrimaryButton
                  label={isSignedIn ? 'Continue to dashboard' : 'Back to sign in'}
                  icon="chevron-forward"
                  iconPosition="right"
                  onPress={() => router.replace(isSignedIn ? '/(auth)/auth-callback' : '/(auth)/sign-in')}
                />
              ) : (
                <PrimaryButton
                  label={step === 'email' ? 'Send reset code' : step === 'code' ? 'Verify code' : 'Update password'}
                  loadingLabel={
                    step === 'email' ? 'Sending reset code...' : step === 'code' ? 'Verifying code...' : 'Updating password...'
                  }
                  icon="lock-closed-outline"
                  loading={busy}
                  onPress={() => void handleSubmit()}
                />
              )}
            </View>

            {step === 'code' && (
              <View style={s.linkRow}>
                <TouchableOpacity onPress={() => void resend()} disabled={busy}>
                  <Text style={s.linkText}>Resend code</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => void changeEmail()} disabled={busy}>
                  <Text style={s.linkText}>Use a different email</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.bg },

  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  backText: { color: Brand.navy, fontSize: 14, fontWeight: '600' },

  centerContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 32, alignItems: 'center' },

  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Brand.lightBlue,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },

  title: { color: Brand.navy, fontSize: 24, fontWeight: '800', marginBottom: 8, textAlign: 'center' },
  subtitle: {
    color: Brand.navy,
    fontSize: 14,
    lineHeight: 21,
    opacity: 0.6,
    textAlign: 'center',
    marginBottom: 28,
    maxWidth: 320,
  },

  formBlock: { width: '100%', maxWidth: 380 },

  hintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(0,80,245,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(0,80,245,0.16)',
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  hintText: { flex: 1, color: Brand.navy, fontSize: 12, lineHeight: 17, opacity: 0.75 },

  linkRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  linkText: { color: Brand.blue, fontSize: 13, fontWeight: '700' },
})

/**
 * Shared building blocks for the native auth screens. They mirror the website
 * auth pages: navy/blue palette, 16px rounded inputs with a blue focus ring,
 * red error banner, blue primary button with a spinner while loading.
 */
import { useState, type ComponentRef, type ReactNode, type Ref } from 'react'
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type TextInputProps,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Brand } from '@/constants/theme'

type IoniconsName = React.ComponentProps<typeof Ionicons>['name']

export function AuthField({
  label,
  icon,
  error,
  secure,
  right,
  ref,
  ...props
}: {
  ref?: Ref<ComponentRef<typeof TextInput>>
  label: string
  icon?: IoniconsName
  error?: string
  secure?: boolean
  right?: ReactNode
} & TextInputProps) {
  const [focused, setFocused] = useState(false)
  const [hidden, setHidden] = useState(true)

  return (
    <View style={{ flex: 1 }}>
      <View style={ui.labelRow}>
        <Text style={ui.label}>{label}</Text>
        {right}
      </View>
      <View style={[ui.inputWrap, focused && ui.inputFocused, !!error && ui.inputError]}>
        {icon ? <Ionicons name={icon} size={16} color={Brand.navy} style={{ opacity: 0.35 }} /> : null}
        <TextInput
          ref={ref}
          placeholderTextColor="rgba(0,15,62,0.3)"
          {...props}
          secureTextEntry={secure ? hidden : props.secureTextEntry}
          onFocus={e => {
            setFocused(true)
            props.onFocus?.(e)
          }}
          onBlur={e => {
            setFocused(false)
            props.onBlur?.(e)
          }}
          style={ui.input}
          accessibilityLabel={label}
        />
        {secure ? (
          <TouchableOpacity
            onPress={() => setHidden(v => !v)}
            // No left slop: it would cover the end of the text field, so taps
            // meant to focus the password toggled visibility instead.
            hitSlop={{ top: 10, bottom: 10, left: 0, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
          >
            <Ionicons
              name={hidden ? 'eye-outline' : 'eye-off-outline'}
              size={18}
              color={Brand.navy}
              style={{ opacity: 0.4 }}
            />
          </TouchableOpacity>
        ) : null}
      </View>
      {error ? <Text style={ui.fieldError}>{error}</Text> : null}
    </View>
  )
}

export function ErrorBanner({ message, tone = 'error' }: { message: string; tone?: 'error' | 'warning' }) {
  if (!message) return null
  const warning = tone === 'warning'
  return (
    <View style={[ui.banner, warning && ui.bannerWarning]} accessibilityRole="alert">
      <Ionicons
        name={warning ? 'information-circle-outline' : 'alert-circle-outline'}
        size={16}
        color={warning ? '#92400E' : '#B91C1C'}
      />
      <Text style={[ui.bannerText, warning && { color: '#92400E' }]}>{message}</Text>
    </View>
  )
}

export function PrimaryButton({
  label,
  loadingLabel,
  loading,
  disabled,
  onPress,
  icon,
  iconPosition = 'left',
}: {
  label: string
  loadingLabel?: string
  loading?: boolean
  disabled?: boolean
  onPress: () => void
  icon?: IoniconsName
  iconPosition?: 'left' | 'right'
}) {
  const inactive = loading || disabled
  return (
    <TouchableOpacity
      style={[ui.btn, inactive && ui.btnInactive]}
      onPress={onPress}
      disabled={inactive}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
    >
      {loading ? (
        <>
          <ActivityIndicator size="small" color="white" />
          <Text style={ui.btnText}>{loadingLabel ?? label}</Text>
        </>
      ) : (
        <>
          {icon && iconPosition === 'left' ? <Ionicons name={icon} size={15} color="white" /> : null}
          <Text style={ui.btnText}>{label}</Text>
          {icon && iconPosition === 'right' ? <Ionicons name={icon} size={15} color="white" /> : null}
        </>
      )}
    </TouchableOpacity>
  )
}

export function SecondaryButton({
  label,
  onPress,
  disabled,
  children,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <TouchableOpacity
      style={[ui.secondaryBtn, disabled && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="button"
    >
      {children}
      <Text style={ui.secondaryText}>{label}</Text>
    </TouchableOpacity>
  )
}

export function FullScreenLoader({ message }: { message?: string }) {
  return (
    <View style={ui.center}>
      <ActivityIndicator size="large" color={Brand.blue} />
      {message ? <Text style={ui.loaderText}>{message}</Text> : null}
    </View>
  )
}

/** Full-screen notice, equivalent to the website RequireAuth error card. */
export function AuthStatusScreen({
  icon = 'alert-circle-outline',
  title,
  message,
  actions,
}: {
  icon?: IoniconsName
  title: string
  message: string
  actions: { label: string; onPress: () => void; primary?: boolean }[]
}) {
  return (
    <SafeAreaView style={ui.statusSafe}>
      <View style={ui.statusCard}>
        <View style={ui.statusIcon}>
          <Ionicons name={icon} size={28} color={Brand.blue} />
        </View>
        <Text style={ui.statusTitle}>{title}</Text>
        <Text style={ui.statusMessage}>{message}</Text>
        <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 24 }}>
          {actions.map(action =>
            action.primary ? (
              <PrimaryButton key={action.label} label={action.label} onPress={action.onPress} />
            ) : (
              <SecondaryButton key={action.label} label={action.label} onPress={action.onPress} />
            ),
          )}
        </View>
      </View>
    </SafeAreaView>
  )
}

export const ui = StyleSheet.create({
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  label: { fontSize: 12, fontWeight: '600', color: Brand.navy, opacity: 0.6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 50,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Brand.bg5,
    backgroundColor: 'white',
  },
  inputFocused: {
    borderColor: Brand.blue,
    shadowColor: Brand.blue,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
  inputError: { borderColor: Brand.danger },
  input: { flex: 1, fontSize: 14, color: Brand.navy, paddingVertical: 0 },
  fieldError: { marginTop: 4, fontSize: 11, color: Brand.danger },

  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  bannerWarning: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  bannerText: { flex: 1, fontSize: 12, lineHeight: 18, fontWeight: '600', color: '#B91C1C' },

  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 16,
    backgroundColor: Brand.blue,
    shadowColor: Brand.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 4,
  },
  btnInactive: { backgroundColor: Brand.blue4, shadowOpacity: 0, elevation: 0 },
  btnText: { fontSize: 15, fontWeight: '700', color: 'white' },

  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Brand.bg5,
    backgroundColor: 'white',
  },
  secondaryText: { fontSize: 14, fontWeight: '600', color: Brand.navy },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.bg2, gap: 14 },
  loaderText: { fontSize: 13, color: Brand.navy, opacity: 0.6 },

  statusSafe: { flex: 1, backgroundColor: Brand.bg2, justifyContent: 'center', padding: 24 },
  statusCard: { backgroundColor: 'white', borderRadius: 24, padding: 28, alignItems: 'center' },
  statusIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Brand.lightBlue,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  statusTitle: { fontSize: 20, fontWeight: '800', color: Brand.navy, textAlign: 'center' },
  statusMessage: { marginTop: 10, fontSize: 13, lineHeight: 20, color: Brand.navy, opacity: 0.65, textAlign: 'center' },
})

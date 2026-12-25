/**
 * Reusable building blocks for the Holder dashboard, styled after the
 * website's Holder components (cards, pills, buttons, inputs, banners).
 */
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
  type RefreshControlProps,
} from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { KeyboardAwareView } from './KeyboardAwareView'

export type IconName = React.ComponentProps<typeof Ionicons>['name']

// ── Screen ────────────────────────────────────────────────────────────────

/** Scrollable page body under the shared Holder header (website PageContainer). */
export function HolderScreen({
  children,
  scrollRef,
  refreshControl,
}: {
  children: ReactNode
  scrollRef?: React.Ref<ScrollViewInstance>
  refreshControl?: ReactElement<RefreshControlProps>
}) {
  return (
    <KeyboardAwareView>
      <ScrollView
        ref={scrollRef}
        style={s.screen}
        contentContainerStyle={s.screenContent}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </KeyboardAwareView>
  )
}

export function PageTitle({ title, subtitle, size = 24 }: { title: string; subtitle?: string; size?: number }) {
  return (
    <View>
      <Text style={[s.pageTitle, { fontSize: size }]}>{title}</Text>
      {subtitle ? <Text style={s.pageSubtitle}>{subtitle}</Text> : null}
    </View>
  )
}

export function SectionLabel({ children, style }: { children: ReactNode; style?: StyleProp<any> }) {
  return <Text style={[s.sectionLabel, style]}>{children}</Text>
}

// ── Cards ─────────────────────────────────────────────────────────────────

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>
}

/** Card with a tinted header strip, as on the Claim credentials page. */
export function SectionCard({ title, description, children, tinted = true }: { title: string; description?: string; children: ReactNode; tinted?: boolean }) {
  return (
    <View style={[s.card, { padding: 0, overflow: 'hidden' }]}>
      <View style={[s.sectionHead, tinted && { backgroundColor: H.softBlue2 }]}>
        <Text style={s.sectionTitle}>{title}</Text>
        {description ? <Text style={s.sectionDesc}>{description}</Text> : null}
      </View>
      <View style={s.sectionBody}>{children}</View>
    </View>
  )
}

export function StatCard({ label, value, icon, color, bg }: { label: string; value: string; icon: IconName; color: string; bg: string }) {
  return (
    <View style={[s.card, s.statCard]}>
      <View style={[s.statIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={24} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.statLabel}>{label}</Text>
        <Text style={s.statValue}>{value}</Text>
      </View>
    </View>
  )
}

// ── Pills, banners, empty states ──────────────────────────────────────────

export type Tone = 'green' | 'red' | 'blue' | 'amber' | 'gray'

const toneColors: Record<Tone, { fg: string; bg: string; border: string }> = {
  green: { fg: H.green, bg: H.greenBg, border: '#BBF7D0' },
  red: { fg: H.red, bg: H.redBg, border: H.redBorder },
  blue: { fg: H.brand, bg: H.blueBg, border: H.outlineBorder },
  amber: { fg: H.amber, bg: H.amberBg, border: H.amberBorder },
  gray: { fg: H.muted2, bg: H.divider, border: H.inputBorder },
}

export function StatusPill({ label, tone, icon, bordered }: { label: string; tone: Tone; icon?: IconName; bordered?: boolean }) {
  const c = toneColors[tone]
  return (
    <View style={[s.pill, { backgroundColor: c.bg }, bordered && { borderWidth: 1, borderColor: c.border }]}>
      {icon ? <Ionicons name={icon} size={13} color={c.fg} /> : null}
      <Text style={[s.pillText, { color: c.fg }]}>{label}</Text>
    </View>
  )
}

export function Banner({ tone, children, action }: { tone: 'success' | 'error' | 'warning' | 'info'; children: ReactNode; action?: ReactNode }) {
  const palette = {
    success: { bg: H.greenBg, fg: H.greenDark, border: '#D1FAE5' },
    error: { bg: H.roseBg, fg: H.roseDark, border: H.roseBg },
    warning: { bg: H.amberBg, fg: H.amberText, border: H.amberBorder },
    info: { bg: H.softBlue2, fg: H.muted, border: H.inputBorder },
  }[tone]
  return (
    <View style={[s.banner, { backgroundColor: palette.bg, borderColor: palette.border }]} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
      <Text style={[s.bannerText, { color: palette.fg }]}>{children}</Text>
      {action}
    </View>
  )
}

export function EmptyState({ children, dashed = true }: { children: ReactNode; dashed?: boolean }) {
  return (
    <View style={[s.empty, dashed && { borderStyle: 'dashed', borderColor: H.outlineBorder }]}>
      <Text style={s.emptyText}>{children}</Text>
    </View>
  )
}

// ── Buttons ───────────────────────────────────────────────────────────────

type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'danger' | 'dangerOutline'

export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
  disabled,
  loading,
  style,
  small,
}: {
  label: string
  onPress?: () => void
  icon?: IconName
  variant?: ButtonVariant
  disabled?: boolean
  loading?: boolean
  style?: StyleProp<ViewStyle>
  small?: boolean
}) {
  const v = buttonVariants[variant]
  const inactive = disabled || loading
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive }}
      disabled={inactive}
      onPress={onPress}
      hitSlop={small ? 4 : undefined}
      style={({ pressed }) => [
        s.button,
        small && s.buttonSmall,
        { backgroundColor: v.bg, borderColor: v.border },
        pressed && !inactive && { backgroundColor: v.pressed },
        inactive && { opacity: 0.5 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={v.fg} /> : icon ? <Ionicons name={icon} size={small ? 14 : 16} color={v.fg} /> : null}
      <Text style={[s.buttonText, small && { fontSize: 12.5 }, { color: v.fg }]}>{label}</Text>
    </Pressable>
  )
}

const buttonVariants: Record<ButtonVariant, { bg: string; fg: string; border: string; pressed: string }> = {
  primary: { bg: H.brand, fg: '#FFFFFF', border: H.brand, pressed: H.brandDark },
  outline: { bg: '#FFFFFF', fg: H.navy, border: H.outlineBorder, pressed: H.softBlue },
  ghost: { bg: 'transparent', fg: H.text2, border: 'transparent', pressed: H.softBlue },
  danger: { bg: H.rose, fg: '#FFFFFF', border: H.rose, pressed: '#E11D48' },
  dangerOutline: { bg: '#FFFFFF', fg: H.red, border: H.redBorder, pressed: H.redBg },
}

export function LinkButton({ label, onPress, color = H.brand, underline = true }: { label: string; onPress: () => void; color?: string; underline?: boolean }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={12}>
      <Text style={[s.link, { color }, underline && { textDecorationLine: 'underline' }]}>{label}</Text>
    </Pressable>
  )
}

/** Pill-shaped toggle chip (filters, segmented choices). */
export function Chip({ label, active, onPress, rounded = 'full' }: { label: string; active: boolean; onPress: () => void; rounded?: 'full' | 'md' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[s.chip, rounded === 'md' && { borderRadius: 9 }, active ? s.chipActive : null]}
    >
      <Text style={[s.chipText, active && { color: '#FFFFFF' }]}>{label}</Text>
    </Pressable>
  )
}

// ── Form controls ─────────────────────────────────────────────────────────

export function FieldLabel({ children, required, optional }: { children: ReactNode; required?: boolean; optional?: boolean }) {
  return (
    <Text style={s.label}>
      {children}
      {required ? <Text style={{ color: H.red }}> *</Text> : null}
      {optional ? <Text style={s.optional}> (optional)</Text> : null}
    </Text>
  )
}

export function TextField({
  label,
  hint,
  required,
  optional,
  error,
  style,
  ...input
}: TextInputProps & { label?: string; hint?: string; required?: boolean; optional?: boolean; error?: string }) {
  const [focused, setFocused] = useState(false)
  const disabled = input.editable === false
  return (
    <View style={{ gap: 6 }}>
      {label ? <FieldLabel required={required} optional={optional}>{label}</FieldLabel> : null}
      <TextInput
        placeholderTextColor="#A0A9C1"
        {...input}
        onFocus={e => { setFocused(true); input.onFocus?.(e) }}
        onBlur={e => { setFocused(false); input.onBlur?.(e) }}
        style={[
          s.input,
          input.multiline && s.inputMultiline,
          focused && s.inputFocused,
          disabled && s.inputDisabled,
          !!error && { borderColor: H.red },
          style,
        ]}
      />
      {error ? <Text style={s.errorText}>{error}</Text> : hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  )
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={[s.checkRow, disabled && { opacity: 0.5 }]}
    >
      <View style={[s.checkbox, checked && s.checkboxOn]}>
        {checked ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
      </View>
      <Text style={s.checkLabel}>{label}</Text>
    </Pressable>
  )
}

// ── Toast ─────────────────────────────────────────────────────────────────

/** Small bottom toast. Returns [element, show]. */
export function useToast(): [ReactNode, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null)
  const [opacity] = useState(() => new Animated.Value(0))
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const show = useCallback((text: string) => {
    if (timer.current) clearTimeout(timer.current)
    setMessage(text)
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start()
    timer.current = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start(() => setMessage(null))
    }, 2600)
  }, [opacity])

  const node = message ? (
    <Animated.View pointerEvents="none" style={[s.toast, { opacity }]} accessibilityLiveRegion="polite">
      <Ionicons name="information-circle" size={17} color="#FFFFFF" />
      <Text style={s.toastText}>{message}</Text>
    </Animated.View>
  ) : null

  return [node, show]
}

// ── Skeleton ──────────────────────────────────────────────────────────────

/** Pulsing placeholder shown while data loads (website `animate-pulse`). */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const [opacity] = useState(() => new Animated.Value(1))
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.45, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [opacity])
  return <Animated.View accessibilityLabel="Loading" style={[{ backgroundColor: '#F1F5F9', borderRadius: 8 }, style, { opacity }]} />
}

// ── Styles ────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: H.page },
  screenContent: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 40, gap: 18 },
  pageTitle: { fontWeight: '600', color: H.navy, letterSpacing: -0.3 },
  pageSubtitle: { marginTop: 4, fontSize: 14, color: H.muted, lineHeight: 20 },
  sectionLabel: { fontSize: 12.5, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase', color: H.muted2 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, padding: 18, ...cardShadow },
  sectionHead: { paddingHorizontal: 18, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: '#EDF1FA' },
  sectionTitle: { fontSize: 15.5, fontWeight: '600', color: H.navy },
  sectionDesc: { marginTop: 4, fontSize: 13.5, color: H.muted, lineHeight: 19 },
  sectionBody: { padding: 18, gap: 16 },
  statCard: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20 },
  statIcon: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  statLabel: { fontSize: 13, fontWeight: '500', color: H.muted },
  statValue: { fontSize: 26, fontWeight: '600', color: H.navy },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', flexShrink: 1, maxWidth: '100%', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { flexShrink: 1, fontSize: 11.5, fontWeight: '600' },
  banner: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
  bannerText: { fontSize: 13.5, lineHeight: 19 },
  empty: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, paddingVertical: 40, paddingHorizontal: 20, alignItems: 'center' },
  emptyText: { fontSize: 14, color: H.muted2, textAlign: 'center' },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, maxWidth: '100%', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  buttonSmall: { minHeight: 40, paddingHorizontal: 12, borderRadius: 9 },
  buttonText: { flexShrink: 1, textAlign: 'center', fontSize: 14, fontWeight: '600' },
  link: { fontSize: 13.5, fontWeight: '600' },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF' },
  chipActive: { backgroundColor: H.brand, borderColor: H.brand },
  chipText: { fontSize: 13, fontWeight: '500', color: H.text2 },
  label: { fontSize: 13.5, fontWeight: '500', color: H.text2 },
  optional: { fontWeight: '400', color: H.muted2 },
  input: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: H.navy },
  inputMultiline: { minHeight: 120, textAlignVertical: 'top', paddingTop: 12 },
  inputFocused: { borderColor: H.brand },
  inputDisabled: { backgroundColor: '#F7F8FB', color: H.muted },
  hint: { fontSize: 12, color: H.muted2, lineHeight: 17 },
  errorText: { fontSize: 12, color: H.red },
  checkRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 4 },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: '#C9D3E8', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: H.brand, borderColor: H.brand },
  checkLabel: { flex: 1, fontSize: 14, color: H.text2, lineHeight: 19 },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 18, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: H.navy, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  toastText: { flex: 1, color: '#FFFFFF', fontSize: 13.5, fontWeight: '500' },
})

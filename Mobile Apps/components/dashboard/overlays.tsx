/**
 * Modal surfaces for the Holder dashboard: centered dialogs, confirmation
 * dialogs, a bottom-sheet picker that stands in for the website's <select>,
 * and a locally drawn QR-style code.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Button, FieldLabel } from './ui'

// ── Dialog ────────────────────────────────────────────────────────────────

type DialogProps = { visible: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode }

export function Dialog({ visible, ...content }: DialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={content.onClose} statusBarTranslucent navigationBarTranslucent>
      <DialogContent {...content} />
    </Modal>
  )
}

/** Separate so its state resets on close: a hidden Modal unmounts its children. */
function DialogContent({ onClose, title, subtitle, children }: Omit<DialogProps, 'visible'>) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // Android gives a Modal its own window, and React Native reports keyboard
  // events only for the main one. So while a field has focus, the dialog moves
  // to the top half of the screen, above the keyboard, and scrolls.
  const [editing, setEditing] = useState(false)
  const available = height - insets.top - insets.bottom
  return (
    <Pressable
      style={[s.backdrop, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }, editing && { justifyContent: 'flex-start', paddingTop: insets.top + 8 }]}
      onPress={onClose}
      onFocus={() => setEditing(true)}
      onBlur={() => setEditing(false)}
    >
      <Pressable style={[s.dialog, { maxHeight: editing ? available * 0.52 : available - 40 }]} onPress={() => {}} accessibilityViewIsModal>
        <View style={s.dialogHead}>
          <View style={{ flex: 1 }}>
            <Text style={s.dialogTitle}>{title}</Text>
            {subtitle ? <Text style={s.dialogSubtitle}>{subtitle}</Text> : null}
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={s.closeBtn} hitSlop={6}>
            <Text style={s.closeText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>{children}</ScrollView>
      </Pressable>
    </Pressable>
  )
}

// ── Confirm ───────────────────────────────────────────────────────────────

export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  destructive = true,
  icon,
  busy,
}: {
  visible: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  destructive?: boolean
  /** Optional tinted icon tile above the title (website settings modals). */
  icon?: { name: React.ComponentProps<typeof Ionicons>['name']; color: string; bg: string }
  /** Disables both buttons and shows a spinner on the confirm button. */
  busy?: boolean
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={s.backdrop} onPress={onCancel}>
        <Pressable style={[s.dialog, { maxWidth: 384, padding: 24 }]} onPress={() => {}} accessibilityViewIsModal>
          {icon ? (
            <View style={[s.confirmIcon, { backgroundColor: icon.bg }]}>
              <Ionicons name={icon.name} size={21} color={icon.color} />
            </View>
          ) : null}
          <Text style={s.confirmTitle}>{title}</Text>
          <Text style={s.confirmMessage}>{message}</Text>
          <View style={s.confirmRow}>
            <Button label="Cancel" icon={icon ? 'close' : undefined} variant="outline" disabled={busy} onPress={onCancel} style={{ flex: 1 }} />
            <Button label={confirmLabel} variant={destructive ? 'danger' : 'primary'} loading={busy} onPress={onConfirm} style={{ flex: 1 }} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

// ── Select ────────────────────────────────────────────────────────────────

export type SelectOption<T extends string | number> = { value: T; label: string; description?: string }

export function SelectField<T extends string | number>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  disabled,
  required,
}: {
  label?: string
  value: T | ''
  options: SelectOption<T>[]
  onChange: (value: T) => void
  placeholder?: string
  disabled?: boolean
  required?: boolean
}) {
  const [open, setOpen] = useState(false)
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const selected = options.find(option => option.value === value)

  return (
    <View style={{ gap: 6 }}>
      {label ? <FieldLabel required={required}>{label}</FieldLabel> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? placeholder}
        accessibilityHint="Opens a list of options"
        disabled={disabled || options.length === 0}
        onPress={() => setOpen(true)}
        style={[s.selectTrigger, (disabled || options.length === 0) && { backgroundColor: '#F7F8FB', opacity: 0.7 }]}
      >
        <Text numberOfLines={1} style={[s.selectText, !selected && { color: '#A0A9C1' }]}>
          {selected ? selected.label : placeholder}
        </Text>
        <Ionicons name="chevron-down" size={17} color={H.muted2} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)} statusBarTranslucent navigationBarTranslucent>
        <Pressable style={s.sheetBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 12, maxHeight: height * 0.7 }]} onPress={() => {}}>
            <View style={s.sheetGrip} />
            <Text style={s.sheetTitle}>{label ?? placeholder}</Text>
            <ScrollView>
              {options.map(option => {
                const isSelected = option.value === value
                return (
                  <Pressable
                    key={String(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => { onChange(option.value); setOpen(false) }}
                    style={({ pressed }) => [s.option, isSelected && s.optionActive, pressed && { backgroundColor: H.softBlue }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[s.optionText, isSelected && { color: H.brand, fontWeight: '700' }]}>{option.label}</Text>
                      {option.description ? <Text style={s.optionDesc}>{option.description}</Text> : null}
                    </View>
                    {isSelected ? <Ionicons name="checkmark" size={18} color={H.brand} /> : null}
                  </Pressable>
                )
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  )
}

// ── QR code ───────────────────────────────────────────────────────────────

/**
 * Locally drawn QR-style matrix for the frontend-only phase. It is derived
 * from `value` so each link looks different, but it is NOT scannable: swap
 * for a real QR renderer (e.g. react-native-qrcode-svg) during integration.
 */
const QR_SIZE = 25

/** Pure, deterministic QR-style matrix (1 = dark) derived from `value`. */
function qrMatrix(value: string): number[] {
  const N = QR_SIZE
  let seed = 0
  for (let i = 0; i < value.length; i++) seed = (seed * 31 + value.charCodeAt(i)) >>> 0
  const random = () => {
    seed ^= seed << 13; seed >>>= 0
    seed ^= seed >>> 17
    seed ^= seed << 5; seed >>>= 0
    return seed
  }
  const finders: [number, number][] = [[0, 0], [0, N - 7], [N - 7, 0]]
  const finder = (r: number, c: number) => {
    for (const [r0, c0] of finders) {
      if (r >= r0 && r < r0 + 7 && c >= c0 && c < c0 + 7) {
        const dr = r - r0, dc = c - c0
        const ring = dr === 0 || dr === 6 || dc === 0 || dc === 6
        const core = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
        return ring || core ? 1 : 0
      }
      if (r >= r0 - 1 && r <= r0 + 7 && c >= c0 - 1 && c <= c0 + 7) return 0
    }
    return -1
  }
  const grid: number[] = []
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const f = finder(r, c)
    grid.push(f === -1 ? (random() % 100 < 47 ? 1 : 0) : f)
  }
  return grid
}

/**
 * Locally drawn QR-style matrix for the frontend-only phase. It is derived
 * from `value` so each link looks different, but it is NOT scannable: swap
 * for a real QR renderer (e.g. react-native-qrcode-svg) during integration.
 */
export function QrCode({ value, size = 180 }: { value: string; size?: number }) {
  const cells = useMemo(() => qrMatrix(value), [value])
  const cell = Math.floor(size / (QR_SIZE + 2))
  const inner = cell * QR_SIZE
  return (
    <View style={[s.qrWrap, { width: inner + cell * 2, height: inner + cell * 2, padding: cell }]} accessibilityLabel="QR code for the share link" accessibilityRole="image">
      <View style={{ width: inner, height: inner, flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((on, i) => (
          <View key={i} style={{ width: cell, height: cell, backgroundColor: on ? '#000000' : '#FFFFFF' }} />
        ))}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: H.overlay, alignItems: 'center', justifyContent: 'center', padding: 20 },
  dialog: { width: '100%', maxWidth: 520, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 22, elevation: 8, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  dialogHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 16 },
  dialogTitle: { fontSize: 18, fontWeight: '600', color: H.navy },
  dialogSubtitle: { marginTop: 4, fontSize: 13.5, color: H.muted },
  closeBtn: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  closeText: { fontSize: 13.5, color: H.text2, fontWeight: '500' },
  confirmTitle: { fontSize: 18, fontWeight: '800', color: H.navy, marginBottom: 6 },
  confirmMessage: { fontSize: 13.5, fontWeight: '500', color: H.navMuted, lineHeight: 20, marginBottom: 20 },
  confirmRow: { flexDirection: 'row', gap: 10 },
  confirmIcon: { width: 42, height: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  selectTrigger: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF', paddingHorizontal: 14 },
  selectText: { flex: 1, fontSize: 14, color: H.navy },
  sheetBackdrop: { flex: 1, backgroundColor: H.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 12, paddingTop: 8 },
  sheetGrip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: H.border, marginBottom: 10 },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: H.navy, paddingHorizontal: 8, marginBottom: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 14, borderRadius: 12 },
  optionActive: { backgroundColor: H.soft },
  optionText: { fontSize: 14.5, color: H.navy, fontWeight: '500' },
  optionDesc: { fontSize: 12, color: H.muted, marginTop: 2 },
  qrWrap: { backgroundColor: '#FFFFFF', alignSelf: 'center', borderRadius: 4 },
})

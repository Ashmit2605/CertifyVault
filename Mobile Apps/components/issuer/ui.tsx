/**
 * Issuer-specific building blocks on top of the shared dashboard UI:
 * page header with action, search bar, pagination, status pills, summary
 * tiles and segmented tabs, styled after the website's issuer pages.
 */
import { type ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import { H, cardShadow } from '@/constants/dashboardTheme'
import { Button, PageTitle, StatusPill, type IconName, type Tone } from '@/components/dashboard/ui'
import { type CertificateStatus } from '@/lib/api/certificates'

const STATUS_LABELS: Record<CertificateStatus, string> = {
  issued: 'Issued',
  pending_registration: 'Pending',
  registration_failed: 'Registration failed',
  revocation_pending: 'Revocation pending',
  revoked: 'Revoked',
  expired: 'Expired',
}

/** Website `PageHeader`: title, description and an optional brand action button. */
export function PageHeader({ title, description, action }: { title: string; description?: string; action?: { label: string; icon?: IconName; onPress: () => void } }) {
  return (
    <View style={{ gap: 14 }}>
      <PageTitle title={title} subtitle={description} />
      {action ? <Button label={action.label} icon={action.icon} onPress={action.onPress} style={{ alignSelf: 'flex-start' }} /> : null}
    </View>
  )
}

/** Small uppercase label above a page title ("ISSUER WORKSPACE", "HOLDER SUPPORT"). */
export function Eyebrow({ children, icon }: { children: string; icon?: IconName }) {
  return (
    <View style={s.eyebrow}>
      {icon ? <Ionicons name={icon} size={14} color={H.brand} /> : null}
      <Text style={s.eyebrowText}>{children}</Text>
    </View>
  )
}

export function SearchBar({ value, onChangeText, placeholder, right }: { value: string; onChangeText: (value: string) => void; placeholder: string; right?: ReactNode }) {
  return (
    <View style={s.searchRow}>
      <View style={s.search}>
        <Ionicons name="search" size={16} color={H.muted3} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={H.muted3}
          style={s.searchInput}
          returnKeyType="search"
          accessibilityLabel={placeholder}
        />
        {value ? (
          <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={17} color={H.muted3} />
          </Pressable>
        ) : null}
      </View>
      {right}
    </View>
  )
}

export function IconButton({ icon, onPress, label, color = H.text2, disabled }: { icon: IconName; onPress: () => void; label: string; color?: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: H.soft }, disabled && { opacity: 0.4 }]}
    >
      <Ionicons name={icon} size={17} color={color} />
    </Pressable>
  )
}

/** "Showing x–y of N" plus Previous / Next. Renders nothing for an empty list. */
export function Pagination({ page, pageSize, total, noun, onChange }: { page: number; pageSize: number; total: number; noun: string; onChange: (page: number) => void }) {
  if (total === 0) return null
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(page, pageCount)
  return (
    <View style={s.pagination}>
      <Text style={s.paginationText}>
        Showing {(current - 1) * pageSize + 1}–{Math.min(current * pageSize, total)} of {total} {noun}
      </Text>
      <View style={s.paginationRow}>
        <Button label="Previous" icon="chevron-back" variant="outline" small disabled={current <= 1} onPress={() => onChange(current - 1)} />
        <Text style={s.paginationPage}>Page {current} of {pageCount}</Text>
        <Button label="Next" variant="outline" small disabled={current >= pageCount} onPress={() => onChange(current + 1)} />
      </View>
    </View>
  )
}

export function paginate<T>(items: T[], page: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const current = Math.min(page, pageCount)
  return items.slice((current - 1) * pageSize, current * pageSize)
}

const statusTone: Record<CertificateStatus, Tone> = {
  issued: 'green',
  pending_registration: 'amber',
  registration_failed: 'red',
  revocation_pending: 'amber',
  revoked: 'gray',
  expired: 'gray',
}

export function CertStatusPill({ status }: { status: CertificateStatus }) {
  return <StatusPill label={STATUS_LABELS[status]} tone={statusTone[status]} />
}

export type TileTone = 'blue' | 'green' | 'amber' | 'rose' | 'slate' | 'violet'

export const tileColors: Record<TileTone, { fg: string; bg: string }> = {
  blue: { fg: H.brand, bg: H.blueBg },
  green: { fg: '#059669', bg: '#ECFDF5' },
  amber: { fg: '#D97706', bg: '#FFFBEB' },
  rose: { fg: H.rose, bg: H.roseBg },
  slate: { fg: '#64748B', bg: '#F1F5F9' },
  violet: { fg: '#7C3AED', bg: '#F5F3FF' },
}

/** Compact summary card (label, bold value, tinted icon on the right) for two-column grids. */
export function SummaryTile({ label, value, icon, tone, active, onPress }: { label: string; value: number | string; icon: IconName; tone: TileTone; active?: boolean; onPress?: () => void }) {
  const c = tileColors[tone]
  const body = (
    <>
      <View style={{ flex: 1 }}>
        <Text style={s.tileLabel} numberOfLines={2}>{label}</Text>
        <Text style={s.tileValue}>{value}</Text>
      </View>
      <View style={[s.tileIcon, { backgroundColor: c.bg }]}>
        <Ionicons name={icon} size={18} color={c.fg} />
      </View>
    </>
  )
  if (!onPress) return <View style={s.tile}>{body}</View>
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }} style={[s.tile, active && s.tileActive]}>
      {body}
    </Pressable>
  )
}

/** Two-column wrapper for SummaryTile. */
export function TileGrid({ children }: { children: ReactNode }) {
  return <View style={s.grid}>{children}</View>
}

/** Brand-filled segmented tabs (website tablist), horizontally scrollable. */
export function SegmentedTabs<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.segment}>
      {options.map(option => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[s.segmentItem, active && s.segmentItemActive]}
          >
            <Text style={[s.segmentText, active && { color: '#FFFFFF' }]}>{option.label}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

/** Label / value pair used in detail dialogs. */
export function DetailRow({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <View style={s.detail}>
      <Text style={s.detailLabel}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number'
        ? <Text style={[s.detailValue, mono && s.mono]} selectable>{value}</Text>
        : value}
    </View>
  )
}

/** Vertical progress list (revocation status, alert timeline). */
export function StepList({ steps }: { steps: { label: string; done: boolean; detail?: string }[] }) {
  return (
    <View>
      {steps.map((step, index) => (
        <View key={step.label} style={s.step}>
          <View style={{ alignItems: 'center' }}>
            <View style={[s.stepDot, step.done && s.stepDotDone]}>
              {step.done ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
            </View>
            {index < steps.length - 1 ? <View style={s.stepLine} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: 14 }}>
            <Text style={[s.stepLabel, !step.done && { color: H.muted3 }]}>{step.label}</Text>
            {step.detail ? <Text style={s.stepDetail}>{step.detail}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  )
}

export const issuerStyles = StyleSheet.create({
  listCard: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, overflow: 'hidden', ...cardShadow },
  listRow: { paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderTopColor: H.divider, gap: 6 },
  rowTitle: { fontSize: 14.5, fontWeight: '600', color: H.navy },
  rowSub: { fontSize: 13, color: H.muted, lineHeight: 18 },
  rowMeta: { fontSize: 12, color: H.muted2 },
  mono: { fontFamily: 'monospace', fontSize: 12, color: H.navy },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  softBox: { backgroundColor: H.softBlue, borderRadius: 12, padding: 14, gap: 4 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: H.navy },
  cardDesc: { fontSize: 13, color: H.muted, marginTop: 2, lineHeight: 18 },
})

const s = StyleSheet.create({
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  eyebrowText: { flexShrink: 1, fontSize: 11.5, fontWeight: '700', letterSpacing: 1.6, color: H.brand, textTransform: 'uppercase' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF' },
  searchInput: { flex: 1, fontSize: 14, color: H.navy, paddingVertical: 8 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  pagination: { gap: 10 },
  paginationText: { fontSize: 12, color: H.muted2 },
  paginationRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  paginationPage: { fontSize: 12, fontWeight: '500', color: H.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '47%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, padding: 14, ...cardShadow },
  tileActive: { borderColor: H.brand, backgroundColor: H.blueBg, borderWidth: 1.5 },
  tileLabel: { fontSize: 12.5, fontWeight: '600', color: H.muted },
  tileValue: { marginTop: 4, fontSize: 22, fontWeight: '800', color: H.navy },
  tileIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segment: { gap: 4, padding: 4, borderRadius: 12, backgroundColor: H.blueBg },
  segmentItem: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
  segmentItemActive: { backgroundColor: H.brand },
  segmentText: { fontSize: 13, fontWeight: '600', color: H.navy },
  detail: { gap: 3 },
  detailLabel: { fontSize: 12.5, color: H.muted },
  detailValue: { fontSize: 14, fontWeight: '500', color: H.navy },
  mono: { fontFamily: 'monospace', fontSize: 12 },
  step: { flexDirection: 'row', gap: 12 },
  stepDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: H.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  stepDotDone: { borderColor: H.brand, backgroundColor: H.brand },
  stepLine: { width: 2, flex: 1, minHeight: 14, backgroundColor: H.border },
  stepLabel: { fontSize: 14, fontWeight: '500', color: H.navy },
  stepDetail: { fontSize: 12, color: H.muted2, marginTop: 2, textTransform: 'capitalize' },
})

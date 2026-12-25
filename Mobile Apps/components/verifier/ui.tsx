/** Verifier building blocks on top of the shared dashboard UI. */
import { type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Eyebrow } from '@/components/issuer/ui'
import type { IconName } from '@/components/dashboard/ui'
import type { VerificationMethod, VerificationStatus } from '@/data/verifierMockData'

export const VERIFICATION_STATUS: Record<VerificationStatus, { icon: IconName; color: string; bg: string; label: string }> = {
  verified: { icon: 'checkmark-circle-outline', color: '#16A34A', bg: 'rgba(22,163,74,0.08)', label: 'Verified' },
  review: { icon: 'warning-outline', color: '#D97706', bg: 'rgba(217,119,6,0.08)', label: 'Needs Review' },
  failed: { icon: 'close-circle-outline', color: '#DC2626', bg: 'rgba(220,38,38,0.08)', label: 'Failed' },
  pending: { icon: 'time-outline', color: H.brand, bg: H.blueBg, label: 'Pending' },
}

export const VERIFICATION_METHOD: Record<VerificationMethod, { icon: IconName; label: string }> = {
  qr: { icon: 'qr-code-outline', label: 'QR code' },
  upload: { icon: 'cloud-upload-outline', label: 'File upload' },
  id: { icon: 'key-outline', label: 'Certificate ID' },
}

/** Page heading: optional eyebrow, bold title, description. */
export function Heading({ eyebrow, icon, title, subtitle }: { eyebrow?: string; icon?: IconName; title: string; subtitle?: string }) {
  return (
    <View>
      {eyebrow ? <Eyebrow icon={icon}>{eyebrow}</Eyebrow> : null}
      <Text style={v.title} accessibilityRole="header">{title}</Text>
      {subtitle ? <Text style={v.subtitle}>{subtitle}</Text> : null}
    </View>
  )
}

export function Panel({ children }: { children: ReactNode }) {
  return <View style={v.panel}>{children}</View>
}

/** Marks results that come from sample data, so they can't be taken for real checks. */
export function SampleNotice({ children = 'Sample result, not a real verification. Nothing was checked with an issuer or a blockchain.' }: { children?: string }) {
  return (
    <View style={v.notice}>
      <Ionicons name="flask-outline" size={16} color={H.amberText} />
      <Text style={v.noticeText}>{children}</Text>
    </View>
  )
}

/** Light blue explainer box with an icon tile. */
export function InfoBox({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <View style={v.info}>
      <View style={v.infoIcon}><Ionicons name={icon} size={20} color={H.brand} /></View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={v.sectionTitle}>{title}</Text>
        {children}
      </View>
    </View>
  )
}

export const v = StyleSheet.create({
  title: { fontFamily: 'Figtree_800ExtraBold', fontSize: 24, color: H.navy, letterSpacing: -0.3 },
  subtitle: { marginTop: 4, fontFamily: 'Figtree_400Regular', fontSize: 14, lineHeight: 20, color: H.navMuted },
  panel: { backgroundColor: '#FFFFFF', borderRadius: 24, borderWidth: 1, borderColor: H.border, padding: 18, gap: 16 },
  sectionTitle: { fontFamily: 'Figtree_700Bold', fontSize: 15.5, color: H.navy },
  body: { fontFamily: 'Figtree_400Regular', fontSize: 13.5, lineHeight: 20, color: H.navMuted },
  small: { fontFamily: 'Figtree_400Regular', fontSize: 12, lineHeight: 18, color: H.navMuted },
  footnote: { borderTopWidth: 1, borderTopColor: H.border, paddingTop: 14, fontFamily: 'Figtree_400Regular', fontSize: 12, lineHeight: 18, color: H.navMuted },
  mono: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: H.navMuted },
  recordTitle: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: H.navy },
  record: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.border, padding: 14 },
  notice: { flexDirection: 'row', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: H.amberBorder, backgroundColor: H.amberBg, padding: 12 },
  noticeText: { flex: 1, fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: H.amberText },
  info: { flexDirection: 'row', gap: 12, borderRadius: 16, backgroundColor: H.softBlue, padding: 14 },
  infoIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
})

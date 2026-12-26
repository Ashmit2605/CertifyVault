import { useState } from 'react'
import {
  View, Text, Image, TouchableOpacity, StyleSheet, ScrollView,
  Animated, Easing, useWindowDimensions,
} from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Brand } from '@/constants/theme'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

type IoniconsName = React.ComponentProps<typeof Ionicons>['name']

const trustItems: { icon: IoniconsName; label: string }[] = [
  { icon: 'lock-closed-outline',     label: 'AES-256 Encrypted'    },
  { icon: 'shield-checkmark-outline',label: 'SHA-256 Hashing'       },
  { icon: 'cube-outline',            label: 'Blockchain Anchored'   },
  { icon: 'qr-code-outline',         label: 'QR Verification'       },
  { icon: 'eye-off-outline',         label: 'Privacy First'         },
  { icon: 'document-text-outline',   label: 'Full Audit Trail'      },
]

const steps: { num: string; icon: IoniconsName; title: string; desc: string }[] = [
  { num: '01', icon: 'add-circle-outline',      title: 'Issue',   desc: 'Institutions create and issue certificates through CertifyVault.' },
  { num: '02', icon: 'shield-checkmark-outline',title: 'Protect', desc: 'Stored with AES-256 encryption and SHA-256 fingerprinting.'       },
  { num: '03', icon: 'cube-outline',            title: 'Anchor',  desc: 'Integrity proof recorded on blockchain — tamper-evident.'          },
  { num: '04', icon: 'checkmark-circle-outline',title: 'Verify',  desc: 'Verify instantly via QR scan or certificate upload.'               },
]

const roles: { icon: IoniconsName; role: string; title: string; desc: string; features: string[] }[] = [
  {
    icon: 'business-outline',
    role: 'ISSUERS',
    title: 'Universities & Institutions',
    desc: 'Issue, manage, and protect credentials at scale.',
    features: ['Bulk issuance', 'Custom templates', 'Revocation control', 'Audit trails'],
  },
  {
    icon: 'school-outline',
    role: 'HOLDERS',
    title: 'Students & Graduates',
    desc: 'Your achievements secured in one digital vault.',
    features: ['Digital vault', 'Share via QR', 'Privacy controls', 'Any device'],
  },
  {
    icon: 'search-outline',
    role: 'VERIFIERS',
    title: 'Employers & Organizations',
    desc: 'Verify any credential in seconds with a clear trust score.',
    features: ['Scan QR code', 'Upload certificate', 'AI fraud detection', 'Risk scoring'],
  },
]

const COLLAPSED_BASE = 84

export default function HomeScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height: winH } = useWindowDimensions()

  const collapsedH = COLLAPSED_BASE + insets.bottom
  const expandedH = Math.min(420, Math.max(350, winH * 0.62)) + insets.bottom

  const [progress] = useState(() => new Animated.Value(0))
  const [open, setOpen] = useState(false)

  const setSheet = (toOpen: boolean) => {
    setOpen(toOpen)
    Animated.timing(progress, {
      toValue: toOpen ? 1 : 0,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // height can't use the native driver
    }).start()
  }

  const sheetHeight = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [collapsedH, expandedH],
  })

  // ── Sheet layer cross-fade (collapsed ↔ expanded login) ───────
  const collapsedOpacity = progress.interpolate({
    inputRange: [0, 0.4],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  })
  const expandedOpacity = progress.interpolate({
    inputRange: [0.5, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  })

  const goToLogin = () => {
    setSheet(false)
    router.replace('/(auth)/sign-in')
  }

  return (
    <View style={s.root}>
      {/* ───────── Scrollable content (upper part) ───────── */}
      <SafeAreaView style={s.safe} edges={['top']}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: collapsedH + 20 }}
        >

          {/* ── Hero ── */}
          <View style={s.hero}>
            <View style={s.heroBrandRow}>
              <Image
                source={require('@/assets/images/logo.webp')}
                style={s.heroLogo}
                resizeMode="contain"
              />
              <Text style={s.heroBrand}>CertifyVault</Text>
            </View>
            <View style={s.logoPill}>
              <Ionicons name="shield-checkmark" size={14} color={Brand.blue} />
              <Text style={s.logoPillText}>TRUSTED DIGITAL CREDENTIALS</Text>
            </View>
            <Text style={s.heroHeading}>Verify Every Credential.{' '}
              <Text style={s.heroAccent}>Trust Every Achievement.</Text>
            </Text>
            <Text style={s.heroSub}>
              CertifyVault lets institutions securely issue, store, and verify academic credentials — with AI-powered fraud detection.
            </Text>
            <View style={s.heroPromise}>
              <Text style={s.heroPromiseTitle}>Your credentials. Their trust. One platform.</Text>
              <Text style={s.heroPromiseText}>
                Build a future where every achievement can be verified — instantly, securely, and without doubt.
              </Text>
            </View>
            <View style={s.heroBtns}>
              <TouchableOpacity style={s.btnPrimary} onPress={() => setSheet(true)} activeOpacity={0.85}>
                <Text style={s.btnPrimaryText}>Get Started</Text>
                <Ionicons name="arrow-forward" size={15} color="white" />
              </TouchableOpacity>
            </View>
          </View>

          {/* ── Mini cert card ── */}
          <View style={s.cardWrap}>
            <View style={s.certCard}>
              <View style={s.certCardHeader}>
                <View style={s.certHeaderLeft}>
                  <View style={s.certIconBox}>
                    <Ionicons name="shield-checkmark" size={11} color="white" />
                  </View>
                  <Text style={s.certBrand}>CERTIFYVAULT</Text>
                </View>
                <View style={s.verifiedPill}>
                  <View style={s.verifiedDot} />
                  <Text style={s.verifiedText}>VERIFIED</Text>
                </View>
              </View>
              <View style={s.certBody}>
                <Text style={s.certLabel}>CERTIFICATE OF ACHIEVEMENT</Text>
                <Text style={s.certTitle}>Bachelor of Technology</Text>
                <Text style={s.certSub}>Computer Engineering</Text>
                <View style={s.certDivider} />
                <View style={s.certMeta}>
                  <View>
                    <Text style={s.certMetaLabel}>AWARDED TO</Text>
                    <Text style={s.certMetaVal}>Student Name</Text>
                  </View>
                  <View style={s.certQr}>
                    <Ionicons name="qr-code" size={22} color="white" />
                  </View>
                </View>
                <View style={s.certChecks}>
                  {['SHA-256  ✓ MATCHED', 'BLOCKCHAIN  ✓ VERIFIED'].map(row => (
                    <View key={row} style={s.certCheckRow}>
                      <Text style={s.certCheckLabel}>{row.split('  ')[0]}</Text>
                      <Text style={s.certCheckVal}>{row.split('  ')[1]}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          </View>

          {/* ── Trust bar ── */}
          <View style={s.section}>
            <Text style={s.eyebrow}>SECURE BY DESIGN</Text>
            <View style={s.trustGrid}>
              {trustItems.map(item => (
                <View key={item.label} style={s.trustItem}>
                  <Ionicons name={item.icon} size={14} color={Brand.blue} />
                  <Text style={s.trustLabel}>{item.label}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* ── How it works ── */}
          <View style={[s.section, s.sectionAlt]}>
            <Text style={s.eyebrow}>HOW IT WORKS</Text>
            <Text style={s.sectionTitle}>From Issuance to{'\n'}Verification in Four Steps</Text>
            <View style={s.stepsList}>
              {steps.map((step, i) => (
                <View key={step.num} style={s.stepRow}>
                  <View style={s.stepLeft}>
                    <View style={s.stepIconBox}>
                      <Ionicons name={step.icon} size={16} color="white" />
                    </View>
                    {i < steps.length - 1 && <View style={s.stepLine} />}
                  </View>
                  <View style={s.stepContent}>
                    <Text style={s.stepNum}>{step.num}</Text>
                    <Text style={s.stepTitle}>{step.title}</Text>
                    <Text style={s.stepDesc}>{step.desc}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* ── Roles ── */}
          <View style={s.section}>
            <Text style={s.eyebrow}>BUILT FOR EVERYONE</Text>
            <Text style={s.sectionTitle}>Built for Everyone Who{'\n'}Touches a Credential</Text>
            <View style={s.rolesList}>
              {roles.map(role => (
                <View key={role.role} style={s.roleCard}>
                  <View style={s.roleCardTop}>
                    <View style={s.roleIconBox}>
                      <Ionicons name={role.icon} size={18} color={Brand.blue} />
                    </View>
                    <Text style={s.roleTag}>{role.role}</Text>
                  </View>
                  <Text style={s.roleTitle}>{role.title}</Text>
                  <Text style={s.roleDesc}>{role.desc}</Text>
                  <View style={s.roleFeatures}>
                    {role.features.map(f => (
                      <View key={f} style={s.roleFeatureItem}>
                        <View style={s.roleDot} />
                        <Text style={s.roleFeatureText}>{f}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          </View>

        </ScrollView>
      </SafeAreaView>

      {/* ───────── Dim background when sheet is expanded ───────── */}
      <Animated.View
        pointerEvents={open ? 'auto' : 'none'}
        style={[StyleSheet.absoluteFill, s.overlay, { opacity: progress }]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setSheet(false)} />
      </Animated.View>

      {/* ───────── Bottom sheet ───────── */}
      <Animated.View style={[s.sheet, { height: sheetHeight }]}>

        {/* ── Collapsed CTA ── */}
        <Animated.View
          pointerEvents={open ? 'none' : 'auto'}
          style={[s.sheetLayer, {
            opacity: collapsedOpacity,
            paddingHorizontal: 18,
            paddingTop: 8,
            paddingBottom: insets.bottom + 8,
            justifyContent: 'center',
          }]}
        >
          <View style={s.compactBar}>
            <View style={s.compactLeft}>
              <Image
                source={require('@/assets/images/logo.webp')}
                style={s.compactLogo}
                resizeMode="contain"
              />
              <View style={s.compactBrandCopy}>
                <Text style={s.compactBrand}>CertifyVault</Text>
                <Text style={s.compactTagline}>Your credentials. Their trust.</Text>
              </View>
            </View>
            <TouchableOpacity style={s.compactBtn} onPress={() => setSheet(true)} activeOpacity={0.85}>
              <Text style={s.compactBtnText}>Get Started</Text>
              <Ionicons name="arrow-forward" size={13} color="white" />
            </TouchableOpacity>
          </View>
        </Animated.View>

        {/* ── EXPANDED: login options ── */}
        <Animated.View
          pointerEvents={open ? 'auto' : 'none'}
          style={[s.sheetLayer, { opacity: expandedOpacity, paddingBottom: insets.bottom + 16 }]}
        >
          <Pressable style={s.handleWrap} onPress={() => setSheet(false)} hitSlop={12}>
            <View style={s.handle} />
          </Pressable>

          <Text style={s.loginTitle}>Login</Text>
          <Text style={s.loginDescription}>Choose how you would like to continue.</Text>
          <Text style={s.loginSub}>
            Don&apos;t have an account?{' '}
            <Text style={s.loginLink} onPress={goToLogin}>Sign Up</Text>
          </Text>

          <TouchableOpacity style={s.sheetBtn} onPress={goToLogin} activeOpacity={0.85}>
            <Ionicons name="mail-outline" size={17} color="white" />
            <Text style={s.btnPrimaryText}>Continue with Email</Text>
          </TouchableOpacity>

          <Text style={s.orText}>Or Continue With</Text>

          <View style={s.socialRow}>
            <TouchableOpacity
              style={[s.socialBtn, s.socialApple]}
              onPress={() => { /* TODO: Apple sign-in */ }}
              activeOpacity={0.85}
            >
              <Ionicons name="logo-apple" size={18} color="white" />
              <Text style={[s.socialText, { color: 'white' }]}>Apple</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.socialBtn, s.socialGoogle]}
              onPress={goToLogin}
              activeOpacity={0.85}
            >
              <Ionicons name="logo-google" size={16} color={Brand.navy} />
              <Text style={[s.socialText, { color: Brand.navy }]}>Google</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  )
}

const s = StyleSheet.create({
  root:             { flex: 1, backgroundColor: Brand.bg },
  safe:             { flex: 1, backgroundColor: Brand.bg },

  // Hero
  hero:             { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 22, gap: 13 },
  heroBrandRow:     { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 2 },
  heroLogo:         { width: 36, height: 36 },
  heroBrand:        { fontSize: 18, fontWeight: '800', color: Brand.navy, letterSpacing: -0.3 },
  logoPill:         { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 20, backgroundColor: Brand.lightBlue },
  logoPillText:     { fontSize: 9, fontWeight: '700', letterSpacing: 1, color: Brand.blue },
  heroHeading:      { fontSize: 29, fontWeight: '800', color: Brand.navy, letterSpacing: -0.7, lineHeight: 35 },
  heroAccent:       { color: Brand.blue },
  heroSub:          { fontSize: 14, color: Brand.navy, opacity: 0.65, lineHeight: 21 },
  heroPromise:      { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderLeftWidth: 3, borderLeftColor: Brand.blue, backgroundColor: Brand.bg2, gap: 3 },
  heroPromiseTitle: { fontSize: 12, fontWeight: '700', color: Brand.navy },
  heroPromiseText:  { fontSize: 11, color: Brand.navy, opacity: 0.6, lineHeight: 16 },
  heroBtns:         { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 1 },
  btnPrimary:       { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 13, backgroundColor: Brand.blue, shadowColor: Brand.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 9, elevation: 3 },
  btnPrimaryText:   { fontSize: 14, fontWeight: '700', color: 'white' },
  btnOutline:       { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 13, paddingHorizontal: 20, borderRadius: 14, borderWidth: 1.5, borderColor: Brand.bg5, backgroundColor: 'white' },
  btnOutlineText:   { fontSize: 14, fontWeight: '600', color: Brand.navy },

  // Cert card
  cardWrap:         { paddingHorizontal: 20, paddingBottom: 4 },
  certCard:         { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: Brand.bg4, shadowColor: Brand.navy, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.06, shadowRadius: 16, elevation: 2 },
  certCardHeader:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: Brand.navy },
  certHeaderLeft:   { flexDirection: 'row', alignItems: 'center', gap: 8 },
  certIconBox:      { width: 22, height: 22, borderRadius: 6, backgroundColor: Brand.blue, alignItems: 'center', justifyContent: 'center' },
  certBrand:        { fontSize: 10, fontWeight: '700', letterSpacing: 1.3, color: 'rgba(255,255,255,0.7)' },
  verifiedPill:     { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, backgroundColor: 'rgba(22,163,74,0.2)' },
  verifiedDot:      { width: 5, height: 5, borderRadius: 3, backgroundColor: '#4ADE80' },
  verifiedText:     { fontSize: 9, fontWeight: '700', color: '#4ADE80' },
  certBody:         { padding: 14, backgroundColor: 'white', gap: 4 },
  certLabel:        { fontSize: 9, fontWeight: '700', letterSpacing: 1.3, color: Brand.blue, opacity: 0.7 },
  certTitle:        { fontSize: 15, fontWeight: '800', color: Brand.navy },
  certSub:          { fontSize: 12, color: Brand.navy, opacity: 0.55 },
  certDivider:      { height: 1, backgroundColor: Brand.bg4, marginVertical: 8 },
  certMeta:         { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  certMetaLabel:    { fontSize: 9, fontWeight: '600', color: Brand.navy, opacity: 0.4, marginBottom: 2 },
  certMetaVal:      { fontSize: 13, fontWeight: '700', color: Brand.navy },
  certQr:           { width: 36, height: 36, borderRadius: 9, backgroundColor: Brand.navy, alignItems: 'center', justifyContent: 'center' },
  certChecks:       { marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: Brand.bg2, gap: 6 },
  certCheckRow:     { flexDirection: 'row', justifyContent: 'space-between' },
  certCheckLabel:   { fontSize: 9, fontWeight: '600', color: Brand.navy, opacity: 0.45 },
  certCheckVal:     { fontSize: 9, fontWeight: '700', color: Brand.success },

  // Sections
  section:          { paddingHorizontal: 20, paddingVertical: 28, gap: 15 },
  sectionAlt:       { backgroundColor: Brand.bg2 },
  eyebrow:          { fontSize: 10, fontWeight: '700', letterSpacing: 1.6, color: Brand.blue },
  sectionTitle:     { fontSize: 21, fontWeight: '800', color: Brand.navy, letterSpacing: -0.4, lineHeight: 28 },

  // Trust bar
  trustGrid:        { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  trustItem:        { width: '48%', minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: Brand.bg4, backgroundColor: 'white' },
  trustLabel:       { flexShrink: 1, fontSize: 11, fontWeight: '500', color: Brand.navy, opacity: 0.7 },

  // Steps
  stepsList:        { gap: 0 },
  stepRow:          { flexDirection: 'row', gap: 13 },
  stepLeft:         { alignItems: 'center', width: 34 },
  stepIconBox:      { width: 34, height: 34, borderRadius: 10, backgroundColor: Brand.navy, alignItems: 'center', justifyContent: 'center' },
  stepLine:         { flex: 1, width: 1.5, backgroundColor: Brand.bg4, marginVertical: 4 },
  stepContent:      { flex: 1, paddingBottom: 20, gap: 2 },
  stepNum:          { fontSize: 9, fontWeight: '700', letterSpacing: 1.4, color: Brand.blue, opacity: 0.7 },
  stepTitle:        { fontSize: 15, fontWeight: '700', color: Brand.navy },
  stepDesc:         { fontSize: 12, color: Brand.navy, opacity: 0.58, lineHeight: 18 },

  // Roles
  rolesList:        { gap: 10 },
  roleCard:         { padding: 16, borderRadius: 17, borderWidth: 1, borderColor: Brand.bg4, backgroundColor: 'white', gap: 7 },
  roleCardTop:      { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roleIconBox:      { width: 34, height: 34, borderRadius: 10, backgroundColor: Brand.lightBlue, alignItems: 'center', justifyContent: 'center' },
  roleTag:          { fontSize: 10, fontWeight: '700', letterSpacing: 1.5, color: Brand.blue, opacity: 0.7 },
  roleTitle:        { fontSize: 15, fontWeight: '700', color: Brand.navy },
  roleDesc:         { fontSize: 12, color: Brand.navy, opacity: 0.58, lineHeight: 18 },
  roleFeatures:     { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 },
  roleFeatureItem:  { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, backgroundColor: Brand.bg2 },
  roleDot:          { width: 4, height: 4, borderRadius: 2, backgroundColor: Brand.blue },
  roleFeatureText:  { fontSize: 11, color: Brand.navy, opacity: 0.65 },

  // Overlay
  overlay:          { backgroundColor: 'rgba(0,0,0,0.4)' },

  // Bottom sheet
  sheet:            { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'white', borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden', shadowColor: Brand.navy, shadowOffset: { width: 0, height: -8 }, shadowOpacity: 0.12, shadowRadius: 20, elevation: 20 },
  sheetLayer:       { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16, justifyContent: 'flex-end' },
  compactBar:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  compactLeft:      { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  compactLogo:      { width: 34, height: 34 },
  compactBrandCopy: { flexShrink: 1 },
  compactBrand:     { fontSize: 14, fontWeight: '800', color: Brand.navy, letterSpacing: -0.2 },
  compactTagline:   { marginTop: 2, fontSize: 10, color: Brand.navy, opacity: 0.55 },
  compactBtn:       { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 12, backgroundColor: Brand.blue, shadowColor: Brand.blue, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.18, shadowRadius: 8, elevation: 2 },
  compactBtnText:   { fontSize: 12, fontWeight: '700', color: 'white' },

  // Sheet — expanded (login)
  handleWrap:       { alignSelf: 'center', paddingBottom: 10 },
  handle:           { width: 38, height: 4, borderRadius: 2, backgroundColor: Brand.bg4 },
  loginTitle:       { fontSize: 23, fontWeight: '800', color: Brand.navy, textAlign: 'center', letterSpacing: -0.4 },
  loginDescription: { marginTop: 5, fontSize: 12, color: Brand.navy, opacity: 0.55, textAlign: 'center' },
  loginSub:         { marginTop: 10, marginBottom: 2, fontSize: 12, color: Brand.navy, opacity: 0.6, textAlign: 'center' },
  loginLink:        { color: Brand.blue, fontWeight: '700' },
  sheetBtn:         { minHeight: 48, marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 13, backgroundColor: Brand.blue, shadowColor: Brand.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 9, elevation: 3 },
  orText:           { marginTop: 14, marginBottom: 10, fontSize: 11, color: Brand.navy, opacity: 0.5, textAlign: 'center' },
  socialRow:        { flexDirection: 'row', gap: 10 },
  socialBtn:        { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 13 },
  socialApple:      { backgroundColor: Brand.navy },
  socialGoogle:     { backgroundColor: 'white', borderWidth: 1, borderColor: Brand.bg5 },
  socialText:       { fontSize: 13, fontWeight: '600' },
})
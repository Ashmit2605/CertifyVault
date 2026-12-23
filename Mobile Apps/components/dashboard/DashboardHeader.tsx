/**
 * Mobile version of the website's dashboard TopNav (Holder and Issuer):
 * brand bar with a logout button and a hamburger that opens the right-side
 * navigation drawer, plus the logout confirmation dialog.
 */
import { useState } from 'react'
<<<<<<< HEAD
import { Animated, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
=======
import { Animated, Image, Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
>>>>>>> 15053e5a838a8cf13e7f161280b83a04b8b6d601
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { usePathname, useRouter, type Href } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { useSignOutAndExit } from '@/components/auth/RequireAuth'
import { ConfirmModal } from './overlays'
import type { IconName } from './ui'

const logo = require('@/assets/images/logo.webp')

export type NavItem = { title: string; path: string; href: Href; icon: IconName; activeIcon: IconName }
export type NavEntry = NavItem | { group: string; items: NavItem[] }

export type DashboardHeaderProps = {
  /** e.g. "Holder Dashboard" */
  subtitle: string
  nav: NavEntry[]
  /** Holder uses the logo image, Issuer the shield mark (as on the website). */
  mark: 'logo' | 'shield'
  logoutMessage: string
}

function isActivePath(pathname: string, path: string) {
  return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`)
}

function Brand({ small, subtitle, mark }: { small?: boolean; subtitle: string; mark: 'logo' | 'shield' }) {
  return (
    <View style={s.brand}>
      {mark === 'logo'
        ? <Image source={logo} style={small ? s.logoSmall : s.logo} resizeMode="contain" accessibilityLabel="CertifyVault Logo" />
        : <Ionicons name="shield-checkmark-outline" size={small ? 22 : 26} color={H.brand} accessibilityLabel="CertifyVault Logo" />}
      <View style={{ flexShrink: 1 }}>
        <Text style={s.brandName} numberOfLines={1}>Certify<Text style={{ color: H.brand }}>Vault</Text></Text>
        {!small ? <Text style={s.brandSub} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
    </View>
  )
}

export function DashboardHeader({ subtitle, nav, mark, logoutMessage }: DashboardHeaderProps) {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const pathname = usePathname()
  const signOutAndExit = useSignOutAndExit()
  const { width } = useWindowDimensions()
  const drawerWidth = Math.min(width * 0.85, 340)
  const [mounted, setMounted] = useState(false)
  const [confirmingLogout, setConfirmingLogout] = useState(false)
  const [progress] = useState(() => new Animated.Value(0))
  const translate = progress.interpolate({ inputRange: [0, 1], outputRange: [drawerWidth, 0] })

  const openDrawer = () => {
    progress.setValue(0)
    setMounted(true)
  }
  const animateIn = () => Animated.timing(progress, { toValue: 1, duration: 260, useNativeDriver: Platform.OS !== 'web' }).start()
  const closeDrawer = (after?: () => void) => {
    Animated.timing(progress, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start(() => {
      setMounted(false)
      after?.()
    })
  }
  const go = (href: Href) => closeDrawer(() => router.navigate(href))
  const requestLogout = () => setConfirmingLogout(true)

  const renderItem = (item: NavItem) => {
    const active = isActivePath(pathname, item.path)
    return (
      <Pressable
        key={item.path}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => go(item.href)}
        style={({ pressed }) => [s.navItem, (active || pressed) && { backgroundColor: H.soft }]}
      >
        <Ionicons name={active ? item.activeIcon : item.icon} size={19} color={active ? H.brand : H.navy} />
        <Text style={[s.navText, active && { color: H.brand, fontWeight: '700' }]}>{item.title}</Text>
      </Pressable>
    )
  }

  return (
    <>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <Brand subtitle={subtitle} mark={mark} />
        <View style={s.headerActions}>
          <Pressable onPress={requestLogout} accessibilityRole="button" accessibilityLabel="Log out" style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: H.roseBg }]}>
            <Ionicons name="log-out-outline" size={19} color={H.rose} />
          </Pressable>
          <Pressable onPress={openDrawer} accessibilityRole="button" accessibilityLabel="Open navigation" style={({ pressed }) => [s.iconBtn, pressed && { backgroundColor: H.soft }]}>
            <Ionicons name="menu" size={21} color={H.navy} />
          </Pressable>
        </View>
      </View>

      <Modal visible={mounted} transparent animationType="none" onShow={animateIn} onRequestClose={() => closeDrawer()} statusBarTranslucent navigationBarTranslucent>
        <Animated.View style={[StyleSheet.absoluteFill, s.overlay, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => closeDrawer()} accessibilityLabel="Close navigation" />
        </Animated.View>
        <Animated.View style={[s.drawer, { width: drawerWidth, paddingTop: insets.top, paddingBottom: insets.bottom, transform: [{ translateX: translate }] }]} accessibilityViewIsModal>
          <View style={s.drawerHead}>
            <Brand small subtitle={subtitle} mark={mark} />
            <Pressable onPress={() => closeDrawer()} accessibilityRole="button" accessibilityLabel="Close navigation" style={({ pressed }) => [s.closeBtn, pressed && { backgroundColor: H.soft }]}>
              <Ionicons name="close" size={20} color={H.navy} />
            </Pressable>
          </View>
          <ScrollView style={s.drawerScroll} contentContainerStyle={s.drawerNav}>
            {nav.map(entry => 'group' in entry ? (
              <View key={entry.group} style={{ gap: 4 }}>
                <Text style={s.groupLabel}>{entry.group}</Text>
                {entry.items.map(renderItem)}
              </View>
            ) : renderItem(entry))}
          </ScrollView>
          <View style={s.drawerFoot}>
            <Pressable onPress={() => closeDrawer(requestLogout)} accessibilityRole="button" style={({ pressed }) => [s.navItem, pressed && { backgroundColor: H.roseBg }]}>
              <Ionicons name="log-out-outline" size={19} color={H.rose} />
              <Text style={[s.navText, { color: H.rose, fontWeight: '700' }]}>Log out</Text>
            </Pressable>
          </View>
        </Animated.View>
      </Modal>

      <ConfirmModal
        visible={confirmingLogout}
        title="Log out of CertifyVault?"
        message={logoutMessage}
        confirmLabel="Log out"
        onCancel={() => setConfirmingLogout(false)}
        onConfirm={() => { setConfirmingLogout(false); void signOutAndExit() }}
      />
    </>
  )
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: H.border },
  headerActions: { flexDirection: 'row', gap: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  logo: { width: 34, height: 32 },
  logoSmall: { width: 30, height: 28 },
  brandName: { fontSize: 17, fontWeight: '800', color: H.navy },
  brandSub: { marginTop: 1, fontSize: 11, fontWeight: '600', color: H.navMuted },
  iconBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: H.border, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  overlay: { backgroundColor: 'rgba(0,15,62,0.4)' },
  drawer: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: '#FFFFFF', borderLeftWidth: 1, borderLeftColor: H.border, elevation: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: -4, height: 0 } },
  drawerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: H.border },
  closeBtn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  drawerScroll: { flex: 1 },
  drawerNav: { paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  groupLabel: { paddingLeft: 47, paddingRight: 16, paddingTop: 12, paddingBottom: 4, fontSize: 12, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase', color: H.navMuted },
  navItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12 },
  navText: { flex: 1, flexShrink: 1, fontSize: 14.5, lineHeight: 20, fontWeight: '600', color: H.navy },
  drawerFoot: { borderTopWidth: 1, borderTopColor: H.border, padding: 12 },
})

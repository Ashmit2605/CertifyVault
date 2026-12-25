import { Tabs } from 'expo-router'
import { RequireAuth } from '@/components/auth/RequireAuth'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { VerifierHeader } from '@/components/verifier/VerifierHeader'
import { VerifierStoreProvider } from '@/components/verifier/VerifierStore'

type IconName = React.ComponentProps<typeof Ionicons>['name']

/** Bottom tabs hold the five most-used pages; the header drawer lists all seven website nav items. */
const tabs: { name: string; title: string; icon: IconName; active: IconName }[] = [
  { name: 'index', title: 'Dashboard', icon: 'grid-outline', active: 'grid' },
  { name: 'verify', title: 'Verify', icon: 'shield-checkmark-outline', active: 'shield-checkmark' },
  { name: 'history', title: 'History', icon: 'time-outline', active: 'time' },
  { name: 'saved', title: 'Saved', icon: 'bookmark-outline', active: 'bookmark' },
  { name: 'profile', title: 'Settings', icon: 'settings-outline', active: 'settings' },
]

/** Routes reachable from the drawer only. */
const hiddenRoutes = ['bulk', 'reports']

function VerifierLayoutTabs() {
  const insets = useSafeAreaInsets()

  return (
    <Tabs
      screenOptions={{
        header: () => <VerifierHeader />,
        sceneStyle: { backgroundColor: H.page },
        tabBarActiveTintColor: H.brand,
        tabBarInactiveTintColor: H.navMuted,
        tabBarHideOnKeyboard: true,
        // Fixed-height bar: large system fonts would clip the labels.
        tabBarAllowFontScaling: false,
        tabBarStyle: {
          backgroundColor: 'white',
          borderTopColor: H.border,
          height: 64 + insets.bottom,
          paddingBottom: Math.max(10, insets.bottom),
          paddingTop: 8,
        },
        tabBarLabelStyle: { fontFamily: 'Figtree_600SemiBold', fontSize: 10.5 },
      }}
    >
      {tabs.map(tab => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{ title: tab.title, tabBarIcon: ({ focused, color }) => <Ionicons name={focused ? tab.active : tab.icon} size={21} color={color as string} /> }}
        />
      ))}
      {hiddenRoutes.map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
    </Tabs>
  )
}

/** Only signed-in, active verifier accounts (checked by the backend) reach these screens. */
export default function VerifierLayout() {
  return (
    <RequireAuth role="verifier">
      <VerifierStoreProvider>
        <VerifierLayoutTabs />
      </VerifierStoreProvider>
    </RequireAuth>
  )
}

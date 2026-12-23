import { Tabs } from 'expo-router'
import { RequireAuth } from '@/components/auth/RequireAuth'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { HolderHeader } from '@/components/holder/HolderHeader'
import { HolderStoreProvider } from '@/components/holder/HolderStore'

type IconName = React.ComponentProps<typeof Ionicons>['name']

/**
 * Bottom tabs hold the five most-used website nav items; every website nav
 * item (including Verification and Raise Issue) is in the header drawer.
 */
const tabs: { name: string; title: string; icon: IconName; active: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home-outline', active: 'home' },
  { name: 'certificates', title: 'Certificates', icon: 'document-text-outline', active: 'document-text' },
  { name: 'claims', title: 'Claim', icon: 'ribbon-outline', active: 'ribbon' },
  { name: 'share', title: 'Share', icon: 'share-social-outline', active: 'share-social' },
  { name: 'profile', title: 'Settings', icon: 'settings-outline', active: 'settings' },
]

/** Routes reachable from the drawer only. `activity` has no website counterpart and is hidden. */
const hiddenRoutes = ['verification', 'raise-issue', 'activity']

function HolderLayoutTabs() {
  const insets = useSafeAreaInsets()

  return (
    <Tabs
      screenOptions={{
        header: () => <HolderHeader />,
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
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '600' },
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

/** Only signed-in, active holder accounts (checked by the backend) reach these screens. */
export default function HolderLayout() {
  return (
    <RequireAuth role="holder">
      <HolderStoreProvider>
        <HolderLayoutTabs />
      </HolderStoreProvider>
    </RequireAuth>
  )
}

import { Tabs } from 'expo-router'
import { RequireAuth } from '@/components/auth/RequireAuth'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { IssuerHeader } from '@/components/issuer/IssuerHeader'
import { IssuerStoreProvider } from '@/components/issuer/IssuerStore'

type IconName = React.ComponentProps<typeof Ionicons>['name']

/**
 * Bottom tabs hold the five most-used website nav items; every website nav
 * item is in the header drawer (IssuerHeader), grouped as on the website.
 */
const tabs: { name: string; title: string; icon: IconName; active: IconName }[] = [
  { name: 'dashboard', title: 'Overview', icon: 'grid-outline', active: 'grid' },
  { name: 'certificates', title: 'Certificates', icon: 'document-text-outline', active: 'document-text' },
  { name: 'issue', title: 'Issue', icon: 'add-circle-outline', active: 'add-circle' },
  { name: 'students', title: 'Students', icon: 'school-outline', active: 'school' },
  { name: 'settings', title: 'Settings', icon: 'settings-outline', active: 'settings' },
]

/**
 * Drawer-only and detail routes. `profile`, `profile-edit`, `security` and
 * `change-password` redirect to Settings, as the website's settings sub-routes do.
 */
const hiddenRoutes = [
  'certificate-details',
  'templates',
  'template-editor',
  'student-history',
  'recipients',
  'claim-requests',
  'issues-raised',
  'revocations',
  'revoke',
  'alert',
  'analytics',
  'audit-logs',
  'profile',
  'profile-edit',
  'security',
  'change-password',
]

function IssuerTabsLayoutTabs() {
  return (
    <Tabs
      screenOptions={{
        header: () => <IssuerHeader />,
        sceneStyle: { backgroundColor: H.page },
        tabBarActiveTintColor: H.brand,
        tabBarInactiveTintColor: H.navMuted,
        tabBarStyle: { backgroundColor: 'white', borderTopColor: H.border, height: 64, paddingBottom: 10, paddingTop: 8 },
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

/** Only signed-in, active issuer accounts (checked by the backend) reach these screens. */
export default function IssuerTabsLayout() {
  return (
    <RequireAuth role="issuer">
      <IssuerStoreProvider>
        <IssuerTabsLayoutTabs />
      </IssuerStoreProvider>
    </RequireAuth>
  )
}

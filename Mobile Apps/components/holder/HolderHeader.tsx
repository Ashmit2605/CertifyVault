/** Holder dashboard header: website Holder TopNav items and logout copy. */
import { DashboardHeader, type NavEntry } from '@/components/dashboard/DashboardHeader'

export const HOLDER_NAV: NavEntry[] = [
  { title: 'Home', path: '/', href: '/(holder)', icon: 'home-outline', activeIcon: 'home' },
  { title: 'My Certificates', path: '/certificates', href: '/(holder)/certificates', icon: 'document-text-outline', activeIcon: 'document-text' },
  { title: 'Claim credentials', path: '/claims', href: '/(holder)/claims', icon: 'ribbon-outline', activeIcon: 'ribbon' },
  { title: 'Verification', path: '/verification', href: '/(holder)/verification', icon: 'scan-outline', activeIcon: 'scan' },
  { title: 'Share', path: '/share', href: '/(holder)/share', icon: 'share-social-outline', activeIcon: 'share-social' },
  { title: 'Raise Issue', path: '/raise-issue', href: '/(holder)/raise-issue', icon: 'alert-circle-outline', activeIcon: 'alert-circle' },
  { title: 'Activity', path: '/activity', href: '/(holder)/activity', icon: 'time-outline', activeIcon: 'time' },
  { title: 'Settings', path: '/profile', href: '/(holder)/profile', icon: 'settings-outline', activeIcon: 'settings' },
]

export function HolderHeader() {
  return (
    <DashboardHeader
      subtitle="Holder Dashboard"
      mark="logo"
      nav={HOLDER_NAV}
      logoutMessage="You'll need to sign back in to access your certificates again."
    />
  )
}

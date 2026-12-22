/** Verifier dashboard header: website VerifierTopNav items and logout copy. */
import { DashboardHeader, type NavEntry } from '@/components/dashboard/DashboardHeader'

export const VERIFIER_NAV: NavEntry[] = [
  { title: 'Dashboard', path: '/', href: '/(verifier)', icon: 'grid-outline', activeIcon: 'grid' },
  { title: 'Verify', path: '/verify', href: '/(verifier)/verify', icon: 'shield-checkmark-outline', activeIcon: 'shield-checkmark' },
  { title: 'Bulk verify', path: '/bulk', href: '/(verifier)/bulk', icon: 'documents-outline', activeIcon: 'documents' },
  { title: 'History', path: '/history', href: '/(verifier)/history', icon: 'time-outline', activeIcon: 'time' },
  { title: 'Saved', path: '/saved', href: '/(verifier)/saved', icon: 'bookmark-outline', activeIcon: 'bookmark' },
  { title: 'Reports', path: '/reports', href: '/(verifier)/reports', icon: 'document-text-outline', activeIcon: 'document-text' },
  { title: 'Profile', path: '/profile', href: '/(verifier)/profile', icon: 'person-circle-outline', activeIcon: 'person-circle' },
]

export function VerifierHeader() {
  return (
    <DashboardHeader
      subtitle="Verifier Dashboard"
      mark="shield"
      nav={VERIFIER_NAV}
      logoutMessage="You'll need to sign back in to access the verifier dashboard again."
    />
  )
}

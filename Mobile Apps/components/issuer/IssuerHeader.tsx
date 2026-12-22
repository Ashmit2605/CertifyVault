/** Issuer dashboard header: website IssuerDashLayout nav groups, shield mark and logout copy. */
import { DashboardHeader, type NavEntry } from '@/components/dashboard/DashboardHeader'

export const ISSUER_NAV: NavEntry[] = [
  { title: 'Overview', path: '/dashboard', href: '/(issuer)/dashboard', icon: 'grid-outline', activeIcon: 'grid' },
  {
    group: 'Certificates',
    items: [
      { title: 'Certificates', path: '/certificates', href: '/(issuer)/certificates', icon: 'document-text-outline', activeIcon: 'document-text' },
      { title: 'Issue Certificate', path: '/issue', href: '/(issuer)/issue', icon: 'add-circle-outline', activeIcon: 'add-circle' },
      { title: 'Templates', path: '/templates', href: '/(issuer)/templates', icon: 'albums-outline', activeIcon: 'albums' },
    ],
  },
  { title: 'Students', path: '/students', href: '/(issuer)/students', icon: 'school-outline', activeIcon: 'school' },
  { title: 'Recipients', path: '/recipients', href: '/(issuer)/recipients', icon: 'people-outline', activeIcon: 'people' },
  { title: 'Claim requests', path: '/claim-requests', href: '/(issuer)/claim-requests', icon: 'ribbon-outline', activeIcon: 'ribbon' },
  { title: 'Issues raised', path: '/issues-raised', href: '/(issuer)/issues-raised', icon: 'chatbox-ellipses-outline', activeIcon: 'chatbox-ellipses' },
  {
    group: 'Verification',
    items: [
      { title: 'Revocations', path: '/revocations', href: '/(issuer)/revocations', icon: 'ban-outline', activeIcon: 'ban' },
      { title: 'Fraud & Alerts', path: '/alert', href: '/(issuer)/alert', icon: 'warning-outline', activeIcon: 'warning' },
    ],
  },
  { title: 'Analytics', path: '/analytics', href: '/(issuer)/analytics', icon: 'bar-chart-outline', activeIcon: 'bar-chart' },
  { title: 'Audit Logs', path: '/audit-logs', href: '/(issuer)/audit-logs', icon: 'list-outline', activeIcon: 'list' },
  { title: 'Settings', path: '/settings', href: '/(issuer)/settings', icon: 'settings-outline', activeIcon: 'settings' },
]

export function IssuerHeader() {
  return (
    <DashboardHeader
      subtitle="Issuer Dashboard"
      mark="shield"
      nav={ISSUER_NAV}
      logoutMessage="You'll need to sign back in to access the issuer dashboard again."
    />
  )
}

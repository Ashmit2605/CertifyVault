/**
 * Clerk's hosted Account Portal, opened where the website calls
 * `openUserProfile()` (manage email, password, two-factor). The URL comes from
 * the publishable key, so no Clerk configuration changes are needed:
 *   pk_test_… → <slug>.clerk.accounts.dev → https://<slug>.accounts.dev/user
 *   pk_live_… → clerk.<domain>            → https://accounts.<domain>/user
 */
import * as WebBrowser from 'expo-web-browser'
import { clerkPublishableKey } from './config'

export function accountPortalUrl(key: string = clerkPublishableKey): string | null {
  const encoded = key.split('_')[2]
  if (!encoded) return null
  let frontendApi: string
  try {
    frontendApi = atob(encoded).replace(/\$$/, '')
  } catch {
    return null
  }
  if (frontendApi.endsWith('.clerk.accounts.dev')) {
    return `https://${frontendApi.replace('.clerk.accounts.dev', '.accounts.dev')}/user`
  }
  if (frontendApi.startsWith('clerk.')) {
    return `https://accounts.${frontendApi.slice('clerk.'.length)}/user`
  }
  return null
}

/** Opens the Account Portal in an in-app browser. Resolves false if it can't be opened. */
export async function openAccountPortal(): Promise<boolean> {
  const url = accountPortalUrl()
  if (!url) return false
  try {
    await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.AUTOMATIC })
    return true
  } catch {
    return false
  }
}

/**
 * Shared state for the Google (browser) sign-in.
 *
 * On Android the return link (certifyvault://sso-callback) is delivered to two
 * listeners: the one Clerk's useSSO() waits on, and Expo Router, which treats
 * it as navigation. While a sign-in is waiting for the link, Clerk owns it and
 * app/+native-intent.tsx keeps the router out. Otherwise (Android restarted the
 * app, or the browser wait ended early) the /sso-callback screen finishes it.
 */
export const SSO_CALLBACK_PATH = 'sso-callback'
export const SSO_TIMEOUT_ERROR =
  "Google sign-in did not finish. Check your connection and confirm this build's callback URL is allowlisted in Clerk."

export function ssoNonceError(redirectUrl?: string) {
  const callback = redirectUrl ? `"${redirectUrl}"` : "this build's OAuth callback URL"
  return `Google returned without Clerk's callback nonce. Add ${callback} to the Clerk Dashboard allowed redirect URLs for this instance, then retry.`
}

let waitingForCallback = false

export function setWaitingForSsoCallback(value: boolean) {
  waitingForCallback = value
}

export function isWaitingForSsoCallback() {
  return waitingForCallback
}

/** Matches certifyvault://sso-callback, exp://host/--/sso-callback and /sso-callback. */
export function isSsoCallbackUrl(url: string) {
  return /(^|\/)sso-callback\/?(?=[?#]|$)/.test(url)
}

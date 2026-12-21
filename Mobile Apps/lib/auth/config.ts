/**
 * Mobile auth configuration.
 *
 * Both values are read from EXPO_PUBLIC_* env vars so Metro inlines them into
 * the bundle. Neither is a secret: the Clerk publishable key is designed to be
 * public, and the API URL is the same backend the website talks to.
 */

export const clerkPublishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? ''

// Same default as the website (Website/src/utils/authApi.ts). On a physical
// device or the Android emulator, set EXPO_PUBLIC_API_URL to an address the
// device can reach (e.g. http://192.168.1.20:5000/api or http://10.0.2.2:5000/api).
export const apiBaseUrl = (
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api'
).replace(/\/+$/, '')

import { Redirect } from 'expo-router'

/** The website folds profile and security into one Settings page and redirects its old sub-routes there. */
export default function RedirectToSettings() {
  return <Redirect href="/(issuer)/settings" />
}

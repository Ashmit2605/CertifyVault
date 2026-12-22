/**
 * In-memory state shared by the Verifier screens during the frontend-only
 * phase (saved records, profile edits and notification preferences). It resets
 * when the app restarts. Replace the mutators with API calls during backend
 * integration.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useCurrentProfile } from '@/components/auth/RequireAuth'
import { DEFAULT_PREFERENCES, type VerifierPreferences } from '@/data/verifierMockData'

type VerifierProfile = { fullName: string; avatarUri: string | null }

type VerifierStore = {
  savedIds: string[]
  setSaved: (id: string, saved: boolean) => void
  profile: VerifierProfile
  updateProfile: (changes: Partial<VerifierProfile>) => void
  preferences: VerifierPreferences
  togglePreference: (key: keyof VerifierPreferences) => void
}

const Ctx = createContext<VerifierStore | null>(null)

export function VerifierStoreProvider({ children }: { children: ReactNode }) {
  // The signed-in account that RequireAuth has already loaded.
  const account = useCurrentProfile()
  const [savedIds, setSavedIds] = useState<string[]>([])
  const [profile, setProfile] = useState<VerifierProfile>({
    fullName: `${account.firstName ?? ''} ${account.lastName ?? ''}`.trim(),
    avatarUri: null,
  })
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES)

  const setSaved = useCallback((id: string, saved: boolean) => {
    setSavedIds(current => {
      const others = current.filter(item => item !== id)
      return saved ? [...others, id] : others
    })
  }, [])
  const updateProfile = useCallback((changes: Partial<VerifierProfile>) => {
    setProfile(current => ({ ...current, ...changes }))
  }, [])
  const togglePreference = useCallback((key: keyof VerifierPreferences) => {
    setPreferences(current => ({ ...current, [key]: !current[key] }))
  }, [])

  const value = useMemo(
    () => ({ savedIds, setSaved, profile, updateProfile, preferences, togglePreference }),
    [savedIds, setSaved, profile, updateProfile, preferences, togglePreference],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useVerifierStore() {
  const value = useContext(Ctx)
  if (!value) throw new Error('useVerifierStore must be used inside <VerifierStoreProvider>.')
  return value
}

/**
 * In-memory state shared by the Verifier screens (saved records). It resets
 * when the app restarts. Replace the mutator with API calls during backend
 * integration. Account settings live on the backend: see lib/api/settings.ts.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

type VerifierStore = {
  savedIds: string[]
  setSaved: (id: string, saved: boolean) => void
}

const Ctx = createContext<VerifierStore | null>(null)

export function VerifierStoreProvider({ children }: { children: ReactNode }) {
  const [savedIds, setSavedIds] = useState<string[]>([])

  const setSaved = useCallback((id: string, saved: boolean) => {
    setSavedIds(current => {
      const others = current.filter(item => item !== id)
      return saved ? [...others, id] : others
    })
  }, [])

  const value = useMemo(() => ({ savedIds, setSaved }), [savedIds, setSaved])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useVerifierStore() {
  const value = useContext(Ctx)
  if (!value) throw new Error('useVerifierStore must be used inside <VerifierStoreProvider>.')
  return value
}

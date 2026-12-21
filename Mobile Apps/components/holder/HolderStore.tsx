/**
 * In-memory state shared by the Holder screens during the frontend-only
 * phase (wallet credentials and share links). Replace the initial values and
 * mutators with API calls during backend integration.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import {
  HOLDER_CREDENTIALS,
  INITIAL_SHARE_LINKS,
  type HolderCredential,
  type HolderDiscoverableCertificate,
  type HolderShareLink,
} from '@/data/holderMockData'

type HolderStore = {
  credentials: HolderCredential[]
  addClaimedCredential: (certificate: HolderDiscoverableCertificate) => void
  shareLinks: Record<string, HolderShareLink[]>
  setShareLinks: (certificateId: string, update: (links: HolderShareLink[]) => HolderShareLink[]) => void
}

const Ctx = createContext<HolderStore | null>(null)

export function HolderStoreProvider({ children }: { children: ReactNode }) {
  const [credentials, setCredentials] = useState<HolderCredential[]>(HOLDER_CREDENTIALS)
  const [shareLinks, setAllShareLinks] = useState<Record<string, HolderShareLink[]>>(INITIAL_SHARE_LINKS)

  const addClaimedCredential = useCallback((certificate: HolderDiscoverableCertificate) => {
    setCredentials(current => current.some(item => item.certificateId === certificate.certificateId)
      ? current
      : [{
          claimId: Date.now(),
          certificateId: certificate.certificateId,
          certificateNumber: null,
          title: certificate.title,
          course: certificate.title,
          certificateType: 'Other',
          issueDate: certificate.issueDate,
          status: 'verified',
          institutionName: certificate.institutionName,
          icon: '🎓',
        }, ...current])
  }, [])

  const setShareLinks = useCallback((certificateId: string, update: (links: HolderShareLink[]) => HolderShareLink[]) => {
    setAllShareLinks(current => ({ ...current, [certificateId]: update(current[certificateId] ?? []) }))
  }, [])

  const value = useMemo(() => ({ credentials, addClaimedCredential, shareLinks, setShareLinks }), [credentials, addClaimedCredential, shareLinks, setShareLinks])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useHolderStore() {
  const value = useContext(Ctx)
  if (!value) throw new Error('useHolderStore must be used inside <HolderStoreProvider>.')
  return value
}

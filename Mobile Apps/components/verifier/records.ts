import type { VerificationHistoryItem } from '@/data/verifierMockData'

/** Case-insensitive search over the fields shown on a verification record. */
export function matchesRecord(item: VerificationHistoryItem, search: string) {
  return `${item.certificateId} ${item.certificateType} ${item.holderName} ${item.institution}`
    .toLowerCase()
    .includes(search.trim().toLowerCase())
}

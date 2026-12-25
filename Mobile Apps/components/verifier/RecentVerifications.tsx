/** Verification record list (Dashboard and History). Tapping a record opens its details. */
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { DetailRow } from '@/components/issuer/ui'
import type { VerificationHistoryItem } from '@/data/verifierMockData'
import { VERIFICATION_METHOD, VERIFICATION_STATUS, v } from './ui'

export default function RecentVerifications({ items, limit }: { items: VerificationHistoryItem[]; limit?: number }) {
  const [open, setOpen] = useState<VerificationHistoryItem | null>(null)
  return (
    <View style={{ gap: 8 }}>
      {items.slice(0, limit).map(item => {
        const status = VERIFICATION_STATUS[item.status]
        const method = VERIFICATION_METHOD[item.method]
        return (
          <Pressable
            key={item.id}
            onPress={() => setOpen(item)}
            accessibilityRole="button"
            accessibilityLabel={`View ${item.certificateType}, ${item.certificateId}, ${status.label}`}
            style={({ pressed }) => [v.record, s.row, pressed && { backgroundColor: H.softBlue }]}
          >
            <View style={[s.icon, { backgroundColor: status.bg }]}>
              <Ionicons name={status.icon} size={18} color={status.color} />
            </View>
            <View style={s.info}>
              <View style={s.titleRow}>
                <Text style={[v.recordTitle, { flexShrink: 1 }]} numberOfLines={1}>{item.certificateType}</Text>
                <Ionicons name={method.icon} size={13} color={H.muted3} />
              </View>
              <Text style={v.mono} numberOfLines={1}>{item.certificateId}</Text>
              <Text style={v.small} numberOfLines={1}>{item.institution}</Text>
            </View>
            <View style={s.right}>
              <Text style={[s.score, { backgroundColor: status.bg, color: status.color }]}>{item.trustScore}</Text>
              <Text style={s.time}>{item.verifiedAt}</Text>
            </View>
            <Ionicons name="eye-outline" size={16} color={H.brand} />
          </Pressable>
        )
      })}

      <Dialog visible={!!open} onClose={() => setOpen(null)} title={open?.certificateType ?? ''} subtitle="Sample verification record">
        {open ? (
          <>
            <DetailRow label="Status" value={VERIFICATION_STATUS[open.status].label} />
            <DetailRow label="Certificate ID" value={open.certificateId} mono />
            <DetailRow label="Holder" value={open.holderName} />
            <DetailRow label="Institution" value={open.institution} />
            <DetailRow label="Trust score" value={`${open.trustScore} / 100`} />
            <DetailRow label="Verified" value={open.verifiedAt} />
            <DetailRow label="Method" value={VERIFICATION_METHOD[open.method].label} />
          </>
        ) : null}
      </Dialog>
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, minWidth: 0, gap: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  right: { alignItems: 'flex-end', gap: 4 },
  score: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, fontFamily: 'Figtree_700Bold', fontSize: 12 },
  time: { fontFamily: 'Figtree_400Regular', fontSize: 11, color: H.muted2 },
})

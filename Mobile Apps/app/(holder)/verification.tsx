import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Dialog, QrCode } from '@/components/dashboard/overlays'
import { Button, HolderScreen, PageTitle, StatusPill, type IconName, type Tone } from '@/components/dashboard/ui'
import { HOLDER_VERIFICATIONS, type VerificationRequest, type VerificationStatus } from '@/data/holderMockData'

const statusMeta: Record<VerificationStatus, { tone: Tone; icon: IconName }> = {
  verified: { tone: 'green', icon: 'checkmark' },
  pending: { tone: 'amber', icon: 'time-outline' },
  failed: { tone: 'red', icon: 'close' },
}

const label = (status: VerificationStatus) => status.charAt(0).toUpperCase() + status.slice(1)

export default function Verification() {
  const [verifications] = useState<VerificationRequest[]>(HOLDER_VERIFICATIONS)
  const [qrFor, setQrFor] = useState<VerificationRequest | null>(null)
  const count = (status: VerificationStatus) => verifications.filter(item => item.status === status).length

  return (
    <View style={{ flex: 1 }}>
      <HolderScreen>
        <PageTitle title="Certificate Verification" subtitle="Track verification requests from employers and organizations" />

        <View style={{ gap: 12 }}>
          <View style={[s.stat, { borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' }]}>
            <Text style={[s.statLabel, { color: '#4B5563' }]}>Total Verifications</Text>
            <Text style={[s.statValue, { color: '#111827' }]}>{verifications.length}</Text>
          </View>
          <View style={s.statRow}>
            <View style={[s.stat, { flex: 1, borderColor: '#BBF7D0', backgroundColor: '#F0FDF4' }]}>
              <Text style={[s.statLabel, { color: '#15803D' }]}>Verified</Text>
              <Text style={[s.statValue, { color: '#16A34A' }]}>{count('verified')}</Text>
            </View>
            <View style={[s.stat, { flex: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}>
              <Text style={[s.statLabel, { color: '#B91C1C' }]}>Failed</Text>
              <Text style={[s.statValue, { color: '#DC2626' }]}>{count('failed')}</Text>
            </View>
          </View>
        </View>

        <View style={s.list}>
          <View style={s.listHead}><Text style={s.listHeadText}>Verification requests</Text></View>
          {verifications.map((item, index) => (
            <View key={item.id} style={[s.row, index > 0 && { borderTopWidth: 1, borderTopColor: '#E5E7EB' }]}>
              <View style={s.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.verifier}>{item.verifier}</Text>
                  <Text style={s.sub}>{item.id}</Text>
                </View>
                <StatusPill label={label(item.status)} tone={statusMeta[item.status].tone} icon={statusMeta[item.status].icon} bordered />
              </View>
              <View style={s.meta}>
                <Text style={s.metaLabel}>Certificate</Text>
                <Text style={s.metaValue}>{item.certificate}</Text>
              </View>
              <View style={s.meta}>
                <Text style={s.metaLabel}>Requested Date</Text>
                <Text style={s.metaValue}>{item.requestedAt}</Text>
                <Text style={s.sub}>{item.timestamp}</Text>
              </View>
              <Button label="View QR" icon="qr-code-outline" variant="outline" small style={{ alignSelf: 'flex-start', marginTop: 12, borderColor: '#D1D5DB' }} onPress={() => setQrFor(item)} />
            </View>
          ))}
        </View>

        <View style={{ gap: 14 }}>
          <Text style={s.aboutTitle}>About Certificate Verification</Text>
          <InfoCard icon="qr-code-outline" color="#2563EB" bg="#DBEAFE" title="QR Code Verification" text="Share QR codes with verifiers for instant blockchain verification" />
          <InfoCard icon="download-outline" color="#16A34A" bg="#DCFCE7" title="Download Report" text="Export verification records as PDF for your records" />
        </View>
      </HolderScreen>

      <Dialog visible={!!qrFor} onClose={() => setQrFor(null)} title="Verification QR" subtitle={qrFor ? `${qrFor.certificate} · ${qrFor.verifier}` : undefined}>
        {qrFor ? (
          <View style={{ alignItems: 'center', gap: 12 }}>
            <QrCode value={`https://certifyvault.com/verify/${qrFor.id}`} size={200} />
            <Text style={s.sub}>{qrFor.id}</Text>
            <StatusPill label={label(qrFor.status)} tone={statusMeta[qrFor.status].tone} icon={statusMeta[qrFor.status].icon} bordered />
            <Text style={[s.sub, { textAlign: 'center' }]}>Preview only. A scannable code is generated after backend integration.</Text>
          </View>
        ) : null}
      </Dialog>
    </View>
  )
}

function InfoCard({ icon, color, bg, title, text }: { icon: IconName; color: string; bg: string; title: string; text: string }) {
  return (
    <View style={s.info}>
      <View style={[s.infoIcon, { backgroundColor: bg }]}><Ionicons name={icon} size={22} color={color} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.infoTitle}>{title}</Text>
        <Text style={s.infoText}>{text}</Text>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: 12 },
  stat: { borderWidth: 1, borderRadius: 10, padding: 20 },
  statLabel: { fontSize: 14 },
  statValue: { marginTop: 8, fontSize: 30, fontWeight: '700' },
  list: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  listHead: { backgroundColor: '#F9FAFB', borderBottomWidth: 1, borderBottomColor: '#E5E7EB', paddingHorizontal: 18, paddingVertical: 12 },
  listHeadText: { fontSize: 14, fontWeight: '600', color: '#374151' },
  row: { padding: 18 },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  verifier: { fontSize: 15, fontWeight: '500', color: '#111827' },
  sub: { fontSize: 13, color: '#6B7280', marginTop: 2 },
  meta: { marginTop: 12 },
  metaLabel: { fontSize: 12, fontWeight: '600', color: '#374151' },
  metaValue: { fontSize: 14, color: '#111827', marginTop: 2 },
  aboutTitle: { fontSize: 18, fontWeight: '600', color: '#111827' },
  info: { flexDirection: 'row', gap: 16, alignItems: 'flex-start', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, backgroundColor: '#FFFFFF', padding: 20 },
  infoIcon: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  infoTitle: { fontSize: 15, fontWeight: '600', color: '#111827' },
  infoText: { marginTop: 4, fontSize: 14, color: '#4B5563', lineHeight: 20 },
})

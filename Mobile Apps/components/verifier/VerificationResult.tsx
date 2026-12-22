/** Result of a credential check (website VerificationResult). */
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { H } from '@/constants/dashboardTheme'
import { Button, type IconName } from '@/components/dashboard/ui'
import type { BlockchainProofStatus, CredentialCheckResult } from '@/data/verifierMockData'
import { statusText } from './credentialCheck'
import { Heading, Panel, SampleNotice, v } from './ui'

const GREEN = { fg: '#065F46', icon: '#047857', bg: '#ECFDF5', border: '#A7F3D0' }
const ROSE = { fg: '#9F1239', icon: '#BE123C', bg: '#FFF1F2', border: '#FECDD3' }
const AMBER = { fg: '#92400E', icon: '#B45309', bg: '#FFFBEB', border: '#FDE68A' }

function resultState({ valid, status }: CredentialCheckResult): { label: string; description: string; icon: IconName; tone: typeof GREEN } {
  if (valid) {
    return { label: 'Credential verified', description: 'The signed proof and blockchain record are valid.', icon: 'shield-checkmark-outline', tone: GREEN }
  }
  if (['revoked', 'expired', 'integrity_mismatch', 'registration_failed'].includes(status)) {
    return { label: 'Verification failed', description: 'The credential is not currently valid. Review the checks below.', icon: 'alert-circle-outline', tone: ROSE }
  }
  if (['blockchain_unconfirmed', 'pending_registration', 'revocation_pending'].includes(status)) {
    return { label: 'Verification incomplete', description: 'The credential needs a confirmed registry state before it can be trusted.', icon: 'time-outline', tone: AMBER }
  }
  return { label: 'Could not confirm credential', description: 'The credential was found, but its current status is not verified.', icon: 'help-circle-outline', tone: AMBER }
}

const BLOCKCHAIN: Record<BlockchainProofStatus, { label: string; icon: IconName; color: string }> = {
  confirmed: { label: 'Confirmed and matched', icon: 'checkmark-circle-outline', color: GREEN.icon },
  pending: { label: 'Confirmation is pending', icon: 'time-outline', color: AMBER.icon },
  mismatch: { label: 'Registry proof does not match', icon: 'close-circle-outline', color: ROSE.icon },
  not_checked: { label: 'Not checked for this credential status', icon: 'help-circle-outline', color: '#475569' },
}

function CheckRow({ icon, color, title, text }: { icon: IconName; color: string; title: string; text: string }) {
  return (
    <View style={s.check}>
      <Ionicons name={icon} size={20} color={color} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={s.checkTitle}>{title}</Text>
        <Text style={v.body}>{text}</Text>
      </View>
    </View>
  )
}

export default function VerificationResult({ result, onReset }: { result: CredentialCheckResult; onReset: () => void }) {
  const state = resultState(result)
  const blockchain = BLOCKCHAIN[result.blockchainProofStatus]
  const { credential } = result

  return (
    <>
      <Heading eyebrow="Verification result" title="Credential integrity check" />
      <Button label="Verify another" icon="refresh" variant="outline" onPress={onReset} style={{ alignSelf: 'flex-start' }} />
      <SampleNotice />

      <View style={[s.banner, { backgroundColor: state.tone.bg, borderColor: state.tone.border }]}>
        <Ionicons name={state.icon} size={24} color={state.tone.fg} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[s.bannerTitle, { color: state.tone.fg }]}>{state.label}</Text>
          <Text style={[s.bannerText, { color: state.tone.fg }]}>{state.description}</Text>
          <Text style={[s.bannerStatus, { color: state.tone.fg }]}>Current status: {statusText(result.status)}</Text>
        </View>
      </View>

      <Panel>
        <View style={{ gap: 4 }}>
          <Text style={s.credentialTitle}>{credential.title}</Text>
          <Text style={v.body}>{credential.institutionName ?? 'Issuing institution'}</Text>
          {credential.recipientName ? <Text style={v.body}>{credential.recipientName}</Text> : null}
        </View>

        <View style={s.details}>
          <View style={s.detail}>
            <Text style={s.detailLabel}>Certificate ID</Text>
            <Text style={[s.detailValue, { fontFamily: 'monospace' }]} selectable>{result.certificateId}</Text>
          </View>
          {credential.issueDate ? (
            <View style={s.detail}>
              <Text style={s.detailLabel}>Issue date</Text>
              <Text style={s.detailValue}>{new Date(`${credential.issueDate}T00:00:00`).toLocaleDateString()}</Text>
            </View>
          ) : null}
        </View>

        <CheckRow
          icon="ribbon-outline"
          color={result.signedProofValid ? GREEN.icon : ROSE.icon}
          title="Issuer-signed proof"
          text={result.signedProofValid ? 'Signature is valid.' : 'Signature could not be validated.'}
        />
        <CheckRow icon={blockchain.icon} color={blockchain.color} title="Blockchain integrity" text={blockchain.label} />

        <Text style={v.footnote}>
          Only details allowed by the holder’s sharing settings are displayed. This result does not assess document image
          alterations, OCR field matches, AI generation, or a fraud risk score.
        </Text>
      </Panel>
    </>
  )
}

const s = StyleSheet.create({
  banner: { flexDirection: 'row', gap: 12, borderRadius: 16, borderWidth: 1, padding: 18 },
  bannerTitle: { fontSize: 16, fontWeight: '700' },
  bannerText: { fontSize: 14, lineHeight: 20 },
  bannerStatus: { marginTop: 4, fontSize: 12, fontWeight: '500', textTransform: 'capitalize' },
  credentialTitle: { fontSize: 18, fontWeight: '700', color: H.navy },
  details: { gap: 10, borderTopWidth: 1, borderTopColor: H.border, paddingTop: 16 },
  detail: { gap: 4, borderRadius: 12, backgroundColor: H.page, padding: 12 },
  detailLabel: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', color: H.muted2 },
  detailValue: { fontSize: 14, fontWeight: '600', color: H.navy },
  check: { flexDirection: 'row', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: H.border, padding: 14 },
  checkTitle: { fontSize: 14, fontWeight: '600', color: H.navy },
})

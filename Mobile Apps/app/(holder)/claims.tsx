import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { useHolderStore } from '@/components/holder/HolderStore'
import { SelectField } from '@/components/dashboard/overlays'
import { Banner, Button, Chip, FieldLabel, HolderScreen, LinkButton, PageTitle, SectionCard, StatusPill, TextField, type Tone } from '@/components/dashboard/ui'
import {
  INITIAL_CLAIM_STATUSES,
  MOCK_CLAIM_CODE,
  MOCK_CLAIM_CODE_CERTIFICATE,
  MOCK_EMAIL_CERTIFICATES,
  MOCK_INSTITUTIONS,
  MOCK_OTP,
  formatDate,
  maskEmail,
  mockInstitutionSearch,
  type ClaimStatusLabel,
  type HolderDiscoverableCertificate,
  type HolderInvitation,
  type InstitutionSearchCriteria,
} from '@/data/holderMockData'

const statusTone: Record<ClaimStatusLabel, Tone> = {
  'Invitation pending': 'blue',
  'Request pending': 'amber',
  Claimed: 'green',
  Rejected: 'red',
  Revoked: 'gray',
  Expired: 'gray',
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Simulated network latency so loading states are visible in the mock phase. */
function useMockDelay() {
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  return (ms = 700) => new Promise<boolean>(resolve => setTimeout(() => resolve(alive.current), ms))
}

const normalizeCode = (value: string) => value.replace(/[\s-]/g, '').toUpperCase()

function formatClaimCode(value: string) {
  const raw = normalizeCode(value).replace(/[^A-Z0-9]/g, '').slice(0, 20)
  return raw.match(/.{1,5}/g)?.join('-') ?? ''
}

function formatDob(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8)
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join('/')
}

function isValidDob(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  if (!match) return false
  const [, d, m, y] = match.map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d && date <= new Date()
}

export default function ClaimCredentials() {
  const router = useRouter()
  const wait = useMockDelay()
  const { addClaimedCredential, credentials } = useHolderStore()
  const [statuses, setStatuses] = useState<HolderInvitation[]>(INITIAL_CLAIM_STATUSES)

  const recordClaim = (certificate: HolderDiscoverableCertificate) => {
    addClaimedCredential(certificate)
    setStatuses(current => [
      { claimId: Date.now(), certificateId: certificate.certificateId, title: certificate.title, institutionName: certificate.institutionName, status: 'Claimed' },
      ...current.filter(entry => entry.certificateId !== certificate.certificateId),
    ])
  }
  const isInWallet = (id: string) => credentials.some(item => item.certificateId === id)

  // ── 1. Invitation claim code ──
  const [code, setCode] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const [codeClaim, setCodeClaim] = useState<HolderDiscoverableCertificate | null>(null)
  const [codeMessage, setCodeMessage] = useState('')
  const [usedCodes, setUsedCodes] = useState<string[]>([])

  const checkCode = async () => {
    setCodeBusy(true)
    setCodeMessage('')
    if (!(await wait())) return
    const normalized = normalizeCode(code)
    if (normalized === normalizeCode(MOCK_CLAIM_CODE) && !usedCodes.includes(normalized)) {
      setCodeClaim(MOCK_CLAIM_CODE_CERTIFICATE)
    } else {
      setCodeMessage('This claim code is invalid, expired, or has already been used.')
    }
    setCodeBusy(false)
  }

  const submitCode = async () => {
    if (!codeClaim) return
    setCodeBusy(true)
    if (!(await wait())) return
    recordClaim(codeClaim)
    setUsedCodes(current => [...current, normalizeCode(code)])
    setCodeMessage('Certificate claimed and added to your wallet.')
    setCodeClaim(null)
    setCode('')
    setCodeBusy(false)
  }

  // ── 2. Issuer email + OTP ──
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [emailOtp, setEmailOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpVerified, setOtpVerified] = useState(false)
  const [maskedEmail, setMaskedEmail] = useState('')
  const [sendingOtp, setSendingOtp] = useState(false)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [loadingEmailCerts, setLoadingEmailCerts] = useState(false)
  const [emailCerts, setEmailCerts] = useState<HolderDiscoverableCertificate[]>([])
  const [claimingEmailId, setClaimingEmailId] = useState<string | null>(null)
  const [claimedEmailId, setClaimedEmailId] = useState('')
  const [otpFeedback, setOtpFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const sendEmailOtp = async () => {
    if (!EMAIL_PATTERN.test(email.trim())) { setEmailError('Enter a valid email address.'); return }
    setEmailError('')
    setSendingOtp(true)
    setOtpFeedback(null)
    if (!(await wait())) return
    const masked = maskEmail(email.trim().toLowerCase())
    setEmailOtp('')
    setOtpSent(true)
    setOtpVerified(false)
    setEmailCerts([])
    setMaskedEmail(masked)
    setOtpFeedback({ type: 'success', message: `If this email has eligible certificates, a verification code was sent to ${masked}. (Demo code: ${MOCK_OTP})` })
    setSendingOtp(false)
  }

  const verifyEmailOtp = async () => {
    setVerifyingOtp(true)
    setOtpFeedback(null)
    if (!(await wait())) return
    if (emailOtp !== MOCK_OTP) {
      setOtpFeedback({ type: 'error', message: 'The verification code is incorrect or has expired.' })
      setVerifyingOtp(false)
      return
    }
    setLoadingEmailCerts(true)
    setVerifyingOtp(false)
    if (!(await wait(600))) return
    setEmailCerts(MOCK_EMAIL_CERTIFICATES.filter(item => !isInWallet(item.certificateId)))
    setLoadingEmailCerts(false)
    setOtpVerified(true)
    setOtpFeedback({ type: 'success', message: 'Email verified.' })
  }

  const claimEmailCertificate = async (certificate: HolderDiscoverableCertificate) => {
    setClaimingEmailId(certificate.certificateId)
    setOtpFeedback(null)
    if (!(await wait())) return
    recordClaim(certificate)
    setEmailCerts(current => current.filter(item => item.certificateId !== certificate.certificateId))
    setClaimedEmailId(certificate.certificateId)
    setEmailOtp('')
    setOtpSent(false)
    setOtpVerified(false)
    setOtpFeedback({ type: 'success', message: 'Certificate claimed. Verify your email again before claiming another certificate.' })
    setClaimingEmailId(null)
  }

  // ── 3. Institutional identification ──
  const [institution, setInstitution] = useState('')
  const [useReference, setUseReference] = useState(true)
  const [reference, setReference] = useState('')
  const [fullName, setFullName] = useState('')
  const [prn, setPrn] = useState('')
  const [seat, setSeat] = useState('')
  const [dob, setDob] = useState('')
  const [motherName, setMotherName] = useState('')
  const [criteria, setCriteria] = useState<InstitutionSearchCriteria | null>(null)
  const [results, setResults] = useState<HolderDiscoverableCertificate[]>([])
  const [searched, setSearched] = useState(false)
  const [searching, setSearching] = useState(false)
  const [discoveryError, setDiscoveryError] = useState('')
  const [discoveryOtp, setDiscoveryOtp] = useState('')
  const [discoveryOtpSent, setDiscoveryOtpSent] = useState(false)
  const [discoveryOtpVerified, setDiscoveryOtpVerified] = useState(false)
  const [discoveryMasked, setDiscoveryMasked] = useState('')
  const [discoveryBusy, setDiscoveryBusy] = useState(false)
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const [claimingId, setClaimingId] = useState<string | null>(null)
  const [claimedId, setClaimedId] = useState('')

  const dobInvalid = !!dob && !isValidDob(dob)
  const canSearch = !searching && !!institution && (useReference
    ? !!reference.trim()
    : !!fullName.trim() && !dobInvalid && !!(prn.trim() || seat.trim() || dob || motherName.trim()))

  const search = async (next: InstitutionSearchCriteria) => {
    setCriteria(next)
    setSearching(true)
    setSearched(false)
    setDiscoveryError('')
    setResults([])
    setClaimedId('')
    setDiscoveryOtpSent(false)
    setDiscoveryOtpVerified(false)
    setDiscoveryOtp('')
    setDiscoveryMasked('')
    setApprovalSubmitted(false)
    if (!(await wait(900))) return
    setResults(mockInstitutionSearch(next).filter(item => !isInWallet(item.certificateId)))
    setSearched(true)
    setSearching(false)
  }

  const submitSearch = () => {
    if (!canSearch) return
    void search(useReference
      ? { institutionName: institution, institutionReference: reference.trim() }
      : { institutionName: institution, holderFullName: fullName.trim(), prn: prn.trim(), seatNumber: seat.trim(), dateOfBirth: dob, motherName: motherName.trim() })
  }

  const sendDiscoveryOtp = async () => {
    setDiscoveryBusy(true)
    setDiscoveryError('')
    if (!(await wait())) return
    setDiscoveryMasked('a•••••@pccoer.in')
    setDiscoveryOtpSent(true)
    setDiscoveryOtpVerified(false)
    setDiscoveryBusy(false)
  }

  const verifyDiscoveryOtp = async () => {
    setDiscoveryBusy(true)
    setDiscoveryError('')
    if (!(await wait())) return
    if (discoveryOtp !== MOCK_OTP) setDiscoveryError('The verification code is incorrect or has expired.')
    else setDiscoveryOtpVerified(true)
    setDiscoveryBusy(false)
  }

  const requestApproval = async () => {
    const candidate = results[0]
    if (!candidate) return
    setDiscoveryBusy(true)
    setDiscoveryError('')
    if (!(await wait())) return
    setStatuses(current => [
      { claimId: Date.now(), certificateId: candidate.certificateId, title: candidate.title, institutionName: candidate.institutionName, status: 'Request pending' },
      ...current.filter(entry => entry.certificateId !== candidate.certificateId),
    ])
    setResults([])
    setSearched(true)
    setDiscoveryMasked('')
    setDiscoveryOtpSent(false)
    setDiscoveryOtpVerified(false)
    setApprovalSubmitted(true)
    setDiscoveryBusy(false)
  }

  const claimInstitutionCertificate = async (certificate: HolderDiscoverableCertificate) => {
    setClaimingId(certificate.certificateId)
    setClaimedId('')
    setDiscoveryError('')
    if (!(await wait())) return
    recordClaim(certificate)
    setResults(current => current.filter(item => item.certificateId !== certificate.certificateId))
    setClaimedId(certificate.certificateId)
    setClaimingId(null)
  }

  return (
    <HolderScreen>
      <PageTitle title="Claim credentials" subtitle="Claim an invitation or request ownership verification for an eligible certificate." />

      {/* 1. Claim code */}
      <SectionCard title="1. Claim through Email Invitation" description="Use the invitation link in your email or enter the one-time claim code below.">
        <View style={s.innerBox}>
          <FieldLabel>Invitation claim code</FieldLabel>
          <Text style={s.hint}>Enter the unique code sent by your institution. Claim codes can only be used once.</Text>
          <View style={{ gap: 10, marginTop: 6 }}>
            <TextField
              value={code}
              onChangeText={value => { setCode(formatClaimCode(value)); setCodeClaim(null); setCodeMessage('') }}
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="one-time-code"
              maxLength={23}
              accessibilityLabel="Invitation claim code"
              style={{ letterSpacing: 0.8 }}
            />
            <Button label="Verify code" icon="shield-checkmark-outline" loading={codeBusy && !codeClaim} disabled={codeBusy || normalizeCode(code).length !== 20} onPress={() => void checkCode()} />
          </View>
          <Text style={s.demo}>Demo code: {MOCK_CLAIM_CODE}</Text>
          {codeClaim ? (
            <View style={s.matchBox}>
              <Text style={s.matchTitle}>{codeClaim.title}</Text>
              <Text style={s.matchSub}>Issued by {codeClaim.institutionName ?? 'your institution'}</Text>
              <Button label="Confirm and claim" loading={codeBusy} onPress={() => void submitCode()} style={{ marginTop: 12, alignSelf: 'flex-start' }} />
            </View>
          ) : null}
          {codeMessage ? <Text style={s.status} accessibilityLiveRegion="polite">{codeMessage}</Text> : null}
        </View>
      </SectionCard>

      {/* 2. Issuer email */}
      <SectionCard title="2. Claim through issuer email" description="Enter the email address on your certificate, verify it with an OTP, and view all eligible unclaimed certificates.">
        <TextField
          label="Email address used by the issuer"
          value={email}
          onChangeText={value => {
            setEmail(value); setEmailError(''); setEmailOtp(''); setOtpSent(false); setOtpVerified(false)
            setEmailCerts([]); setClaimedEmailId(''); setOtpFeedback(null)
          }}
          editable={!(sendingOtp || verifyingOtp || (otpSent && !otpVerified))}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          maxLength={320}
          placeholder="Enter the email address on your certificate"
          error={emailError}
          hint="We'll send a one-time code to this address if it has eligible unclaimed certificates. This can differ from your account email."
        />
        <View style={{ gap: 8 }}>
          <Text style={s.hint}>Receive a 6-digit verification code in your email.</Text>
          <Button label={otpSent ? 'Resend OTP' : 'Send OTP'} icon="send-outline" loading={sendingOtp} disabled={!email.trim()} onPress={() => void sendEmailOtp()} />
        </View>
        <TextField
          label="Enter 6-digit verification code"
          value={emailOtp}
          onChangeText={value => setEmailOtp(value.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          maxLength={6}
          autoComplete="one-time-code"
          placeholder="Enter 6-digit OTP"
          editable={otpSent && !otpVerified}
        />
        {otpFeedback ? (
          <Text style={[s.feedback, { color: otpFeedback.type === 'error' ? H.roseDark : '#047857' }]} accessibilityLiveRegion="polite">{otpFeedback.message}</Text>
        ) : null}
        <View style={{ gap: 8 }}>
          <Text style={s.hint}>{maskedEmail ? `Enter the code sent to ${maskedEmail}.` : 'Enter the 6-digit code sent to the issuer email.'}</Text>
          <Button
            label={otpVerified ? 'Email verified' : 'Verify OTP'}
            icon="shield-checkmark-outline"
            loading={verifyingOtp}
            disabled={!otpSent || emailOtp.length !== 6 || otpVerified}
            onPress={() => void verifyEmailOtp()}
          />
        </View>

        {loadingEmailCerts ? <Text style={s.hint}>Loading certificates for this email…</Text> : null}
        {(otpVerified || claimedEmailId) && !loadingEmailCerts && emailCerts.length === 0 ? (
          <Banner tone="info">
            {claimedEmailId ? 'There are no more eligible unclaimed certificates for this email.' : 'No eligible unclaimed certificates were found for this email.'}
          </Banner>
        ) : null}
        {emailCerts.length > 0 ? (
          <View style={{ gap: 12 }}>
            <Text style={s.subheading}>Unclaimed certificates for {maskedEmail}</Text>
            {emailCerts.map(certificate => (
              <View key={certificate.certificateId} style={s.innerBox}>
                <Text style={s.certTitle}>{certificate.title}</Text>
                <Text style={[s.certSub, { flexShrink: 1 }]}>{certificate.institutionName ?? 'Issuing institution'}</Text>
                <Text style={s.certId}>Certificate ID: {certificate.certificateId}</Text>
                <Button
                  label="Claim certificate"
                  icon="shield-checkmark-outline"
                  loading={claimingEmailId === certificate.certificateId}
                  disabled={!otpVerified || claimingEmailId !== null}
                  onPress={() => void claimEmailCertificate(certificate)}
                  style={{ marginTop: 14 }}
                />
              </View>
            ))}
          </View>
        ) : null}
      </SectionCard>

      {/* 3. Institutional identification */}
      <SectionCard tinted={false} title="3. Personal / Institutional Identification" description="Identify a certificate by institution reference or verified institutional details.">
        <SelectField
          label="Institution"
          value={institution}
          onChange={setInstitution}
          placeholder={MOCK_INSTITUTIONS.length ? 'Select an institution' : 'No issuer institutions available'}
          options={MOCK_INSTITUTIONS.map(name => ({ value: name, label: name }))}
        />
        <View style={{ gap: 8 }}>
          <FieldLabel>Identification method</FieldLabel>
          <View style={s.methodRow}>
            <Chip rounded="md" label="Institution Reference" active={useReference} onPress={() => setUseReference(true)} />
            <Chip rounded="md" label="Institution details (no reference)" active={!useReference} onPress={() => setUseReference(false)} />
          </View>
        </View>
        {useReference ? (
          <TextField
            label="Institution Reference"
            value={reference}
            onChangeText={setReference}
            maxLength={255}
            autoCapitalize="characters"
            placeholder="Enter the reference provided by your institution"
            hint="Demo: PCCOER-2026-0457 at PCCOER"
          />
        ) : (
          <>
            <TextField label="Full name" required value={fullName} onChangeText={setFullName} maxLength={255} autoComplete="name" hint="Demo: Atharv Sharma, plus at least one detail below" />
            <TextField label="PRN / Enrollment number" value={prn} onChangeText={setPrn} maxLength={255} autoCapitalize="characters" />
            <TextField label="Seat / Roll number" value={seat} onChangeText={setSeat} maxLength={255} autoCapitalize="characters" />
            <TextField label="Date of birth" value={dob} onChangeText={value => setDob(formatDob(value))} placeholder="DD/MM/YYYY" keyboardType="number-pad" maxLength={10} error={dobInvalid && dob.length === 10 ? 'Enter a valid date of birth.' : undefined} />
            <TextField label="Mother's name" value={motherName} onChangeText={setMotherName} maxLength={255} />
          </>
        )}
        <Button label="Search certificates" icon="search-outline" loading={searching} disabled={!canSearch} onPress={submitSearch} />

        {discoveryError ? (
          <Banner tone="error" action={!searching && criteria && !results.length ? <LinkButton label="Try again" color={H.roseDark} onPress={() => void search(criteria)} /> : undefined}>
            {discoveryError}
          </Banner>
        ) : null}
        {approvalSubmitted ? <Banner tone="warning">Institutional approval has been requested. You can track its status below.</Banner> : null}

        {searching ? (
          <View style={s.resultBox}><Text style={s.hint}>Searching eligible certificates...</Text></View>
        ) : searched && results.length === 0 && !claimedId && !approvalSubmitted ? (
          <View style={s.resultBox}><Text style={[s.hint, { fontSize: 13.5 }]}>No eligible certificates were found.</Text></View>
        ) : results.length > 1 ? (
          <Banner tone="warning">Multiple eligible certificates matched. Add a PRN, seat number, date of birth, or mother&apos;s name and search again.</Banner>
        ) : results.length === 1 && !discoveryOtpVerified ? (
          <View style={s.innerBox}>
            <Text style={s.certTitle}>Verify ownership</Text>
            <Text style={[s.certSub, { lineHeight: 19 }]}>Identification is complete. Certificate details will only be shown after trusted verification.</Text>
            {!discoveryOtpSent ? (
              <Button label="Send code to original issued email" icon="mail-outline" loading={discoveryBusy} onPress={() => void sendDiscoveryOtp()} style={{ marginTop: 14 }} />
            ) : (
              <View style={{ gap: 10, marginTop: 14 }}>
                <Text style={s.hint}>Enter the 6-digit code sent to {discoveryMasked}. (Demo code: {MOCK_OTP})</Text>
                <TextField value={discoveryOtp} onChangeText={value => setDiscoveryOtp(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="Enter 6-digit OTP" autoComplete="one-time-code" />
                <Button label="Verify ownership" icon="shield-checkmark-outline" loading={discoveryBusy} disabled={discoveryOtp.length !== 6} onPress={() => void verifyDiscoveryOtp()} />
              </View>
            )}
            <View style={{ marginTop: 14 }}>
              <LinkButton label="No access to the original email? Request institutional approval" onPress={() => void requestApproval()} />
            </View>
          </View>
        ) : discoveryOtpVerified ? (
          <View style={{ gap: 12 }}>
            {results.map(certificate => (
              <View key={certificate.certificateId} style={[s.innerBox, { backgroundColor: '#FFFFFF' }]}>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={s.awardIcon}><Ionicons name="ribbon-outline" size={20} color={H.brand} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.certTitle}>{certificate.title}</Text>
                    <View style={s.inline}><Ionicons name="business-outline" size={15} color={H.muted} /><Text style={[s.certSub, { flexShrink: 1 }]}>{certificate.institutionName ?? 'Issuing institution'}</Text></View>
                  </View>
                </View>
                <Text style={[s.certId, { marginTop: 14 }]}>Certificate ID: {certificate.certificateId}</Text>
                <View style={[s.inline, { marginTop: 8, flexWrap: 'wrap' }]}>
                  {certificate.issueDate ? <><Ionicons name="calendar-outline" size={14} color={H.muted} /><Text style={s.dates}>Issued: {formatDate(certificate.issueDate)}</Text></> : null}
                  {certificate.expiryDate ? <Text style={s.dates}>  Expires: {formatDate(certificate.expiryDate)}</Text> : null}
                </View>
                <Button label="Claim" loading={claimingId === certificate.certificateId} disabled={claimingId !== null} onPress={() => void claimInstitutionCertificate(certificate)} style={{ marginTop: 16 }} />
              </View>
            ))}
          </View>
        ) : null}

        {claimedId ? (
          <Banner tone="success" action={<LinkButton label="View My Certificates" color="#047857" onPress={() => router.navigate('/(holder)/certificates')} />}>
            Certificate {claimedId} was successfully claimed.
          </Banner>
        ) : null}
      </SectionCard>

      {/* Status list */}
      <View style={s.statusCard}>
        <View style={s.statusHead}><Text style={s.statusTitle}>Invitation and request status</Text></View>
        {statuses.length === 0 ? (
          <Text style={[s.hint, { textAlign: 'center', padding: 28 }]}>No invitations or claim requests found.</Text>
        ) : statuses.map((entry, index) => (
          <View key={entry.certificateId} style={[s.statusRow, index > 0 && { borderTopWidth: 1, borderTopColor: '#EDF1FA' }]}>
            <Text style={s.certTitleMedium}>{entry.title}</Text>
            <Text style={s.certSub}>{entry.institutionName ?? 'Issuing institution'} · {entry.certificateId}</Text>
            <View style={{ marginTop: 8 }}><StatusPill label={entry.status} tone={statusTone[entry.status]} icon="shield-checkmark-outline" /></View>
          </View>
        ))}
      </View>
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  innerBox: { borderRadius: 12, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: H.softBlue3, padding: 16, gap: 2 },
  hint: { fontSize: 12, color: H.muted2, lineHeight: 17 },
  demo: { marginTop: 8, fontSize: 11.5, color: H.muted3 },
  matchBox: { marginTop: 14, borderRadius: 10, borderWidth: 1, borderColor: '#A7F3D0', backgroundColor: '#ECFDF5', padding: 16 },
  matchTitle: { fontSize: 14, fontWeight: '600', color: '#064E3B' },
  matchSub: { marginTop: 4, fontSize: 12, color: '#065F46' },
  status: { marginTop: 12, fontSize: 13.5, color: H.text2 },
  feedback: { fontSize: 13.5, lineHeight: 19 },
  subheading: { fontSize: 14, fontWeight: '600', color: H.navy },
  certTitle: { fontSize: 15, fontWeight: '600', color: H.navy },
  certTitleMedium: { fontSize: 15, fontWeight: '500', color: H.navy },
  certSub: { marginTop: 4, fontSize: 13.5, color: H.muted },
  certId: { marginTop: 8, fontSize: 12, color: H.muted2 },
  methodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  resultBox: { borderRadius: 16, borderWidth: 1, borderColor: H.inputBorder, backgroundColor: '#FFFFFF', paddingVertical: 40, alignItems: 'center' },
  awardIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: H.blueBg, alignItems: 'center', justifyContent: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dates: { fontSize: 12, color: H.muted },
  statusCard: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: H.cardBorder, overflow: 'hidden' },
  statusHead: { paddingHorizontal: 18, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: '#EDF1FA' },
  statusTitle: { fontSize: 15.5, fontWeight: '600', color: H.navy },
  statusRow: { padding: 18 },
})

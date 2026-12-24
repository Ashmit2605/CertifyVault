import { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshControl, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { H } from '@/constants/dashboardTheme'
import { ConfirmModal, SelectField } from '@/components/dashboard/overlays'
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  HolderScreen,
  LinkButton,
  PageTitle,
  SectionCard,
  StatusPill,
  TextField,
  type Tone,
} from '@/components/dashboard/ui'
import { useApiQuery, useApiToken } from '@/lib/api/useApiQuery'
import {
  claimEmailCertificate,
  claimInstitutionCertificate,
  completeClaimCode,
  completeInvitation,
  getClaimDashboard,
  getEmailCertificates,
  requestInstitutionApproval,
  searchInstitutionCertificates,
  sendClaimOtp,
  sendInstitutionOtp,
  verifyClaimCode,
  verifyClaimOtp,
  verifyInstitutionOtp,
  verifyInvitation,
  type ClaimCertificate,
  type ClaimInvitation,
  type ClaimPreview,
  type ClaimRequest,
  type InstitutionSearchCriteria,
} from '@/lib/api/claims'

type ClaimStatusLabel = 'Invitation pending' | 'Request pending' | 'Claimed' | 'Rejected' | 'Revoked' | 'Expired'
type PendingConfirmation =
  | { kind: 'code' }
  | { kind: 'invitation' }
  | { kind: 'email'; certificate: ClaimCertificate }
  | { kind: 'institution'; certificate: ClaimCertificate; criteria: InstitutionSearchCriteria }
  | { kind: 'approval'; certificate: ClaimCertificate; criteria: InstitutionSearchCriteria }

const statusTone: Record<ClaimStatusLabel, Tone> = {
  'Invitation pending': 'blue',
  'Request pending': 'amber',
  Claimed: 'green',
  Rejected: 'red',
  Revoked: 'gray',
  Expired: 'gray',
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMPTY_INVITATIONS: ClaimInvitation[] = []
const EMPTY_CLAIMS: ClaimRequest[] = []

function normalizeCode(value: string) {
  return value.replace(/[\s-]/g, '')
}

function isValidDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [, yearText, monthText, dayText] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date <= new Date()
}

function formatDate(value: string | null) {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function consolidateStatuses(invitations: ClaimInvitation[], claims: ClaimRequest[]) {
  const entries = new Map<string, { certificateId: string; title: string; institutionName: string | null; invitations: ClaimInvitation[]; claims: ClaimRequest[] }>()
  for (const claim of claims) {
    const entry = entries.get(claim.certificateId) ?? {
      certificateId: claim.certificateId,
      title: claim.title,
      institutionName: claim.institutionName,
      invitations: [],
      claims: [],
    }
    entry.claims.push(claim)
    entries.set(claim.certificateId, entry)
  }
  for (const invitation of invitations) {
    const entry = entries.get(invitation.certificateId) ?? {
      certificateId: invitation.certificateId,
      title: invitation.title,
      institutionName: invitation.institutionName,
      invitations: [],
      claims: [],
    }
    entry.invitations.push(invitation)
    entries.set(invitation.certificateId, entry)
  }

  const now = Date.now()
  return Array.from(entries.values()).map((entry) => {
    const claimed = entry.claims.some((claim) => claim.status === 'claimed') ||
      entry.invitations.some((invitation) => invitation.claimStatus === 'claimed' || invitation.usedAt !== null)
    const rejected = entry.claims.some((claim) => claim.status === 'rejected')
    const pendingInvitation = entry.invitations.some((invitation) =>
      invitation.usedAt === null && invitation.revokedAt === null && new Date(invitation.expiresAt).getTime() > now)
    const pendingRequest = entry.claims.some((claim) =>
      claim.status === 'requested' && claim.claimMethod !== 'issuer_invitation')
    const invitationRequestWithoutToken = entry.claims.some((claim) =>
      claim.status === 'requested' && claim.claimMethod === 'issuer_invitation' && entry.invitations.length === 0)
    const revoked = entry.invitations.some((invitation) => invitation.usedAt === null && invitation.revokedAt !== null)
    const expired = entry.invitations.some((invitation) =>
      invitation.usedAt === null && invitation.revokedAt === null && new Date(invitation.expiresAt).getTime() <= now)

    let status: ClaimStatusLabel = 'Request pending'
    if (claimed) status = 'Claimed'
    else if (rejected) status = 'Rejected'
    else if (pendingInvitation || invitationRequestWithoutToken) status = 'Invitation pending'
    else if (pendingRequest) status = 'Request pending'
    else if (revoked) status = 'Revoked'
    else if (expired) status = 'Expired'

    return { ...entry, status }
  })
}

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default function ClaimCredentials() {
  const router = useRouter()
  const params = useLocalSearchParams<{ claimId?: string | string[]; token?: string | string[] }>()
  const requireToken = useApiToken()
  const { data, loading, error: loadError, reload } = useApiQuery(getClaimDashboard, 'Claim information could not be loaded.')
  const invitations = data?.invitations ?? EMPTY_INVITATIONS
  const claims = data?.claims ?? EMPTY_CLAIMS
  const institutions = data?.institutions ?? []
  const statuses = useMemo(() => consolidateStatuses(invitations, claims), [invitations, claims])
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState('')
  const [workflowError, setWorkflowError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null)

  const [code, setCode] = useState('')
  const [codePreview, setCodePreview] = useState<ClaimPreview | null>(null)

  const [invitationUrl, setInvitationUrl] = useState('')
  const [email, setEmail] = useState('')
  const [emailOtp, setEmailOtp] = useState('')
  const [emailOtpSent, setEmailOtpSent] = useState(false)
  const [emailVerified, setEmailVerified] = useState(false)
  const [emailMasked, setEmailMasked] = useState('')
  const [emailCertificates, setEmailCertificates] = useState<ClaimCertificate[]>([])

  const [institution, setInstitution] = useState('')
  const [useReference, setUseReference] = useState(true)
  const [reference, setReference] = useState('')
  const [fullName, setFullName] = useState('')
  const [prn, setPrn] = useState('')
  const [seatNumber, setSeatNumber] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [motherName, setMotherName] = useState('')
  const [criteria, setCriteria] = useState<InstitutionSearchCriteria | null>(null)
  const [institutionResults, setInstitutionResults] = useState<ClaimCertificate[]>([])
  const [institutionSearched, setInstitutionSearched] = useState(false)
  const [institutionOtpSent, setInstitutionOtpSent] = useState(false)
  const [institutionOtp, setInstitutionOtp] = useState('')
  const [institutionOtpVerified, setInstitutionOtpVerified] = useState(false)
  const [institutionMaskedEmail, setInstitutionMaskedEmail] = useState('')
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)

  const [invitationInput, setInvitationInput] = useState<{ claimId: number; token: string } | null>(null)
  const [invitationPreview, setInvitationPreview] = useState<ClaimPreview | null>(null)
  const [invitationOtpSent, setInvitationOtpSent] = useState(false)
  const [invitationOtp, setInvitationOtp] = useState('')
  const [invitationMaskedEmail, setInvitationMaskedEmail] = useState('')
  const [invitationClaimed, setInvitationClaimed] = useState(false)
  const processedInvitation = useRef('')
  const mounted = useRef(false)

  const claimIdParam = paramValue(params.claimId)
  const invitationTokenParam = paramValue(params.token)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!claimIdParam && !invitationTokenParam) return
    const key = `${claimIdParam ?? ''}:${invitationTokenParam ?? ''}`
    if (processedInvitation.current === key) return
    processedInvitation.current = key

    const clearRouteSecret = () => {
      if (processedInvitation.current === key) {
        router.setParams({ claimId: undefined, token: undefined })
      }
    }
    const run = async () => {
      const claimId = Number(claimIdParam)
      if (!Number.isSafeInteger(claimId) || claimId < 1 || !invitationTokenParam || invitationTokenParam.length < 20 || invitationTokenParam.length > 256) {
        if (mounted.current && processedInvitation.current === key) setWorkflowError('This invitation link is invalid or incomplete.')
        clearRouteSecret()
        return
      }

      if (mounted.current && processedInvitation.current === key) {
        setInvitationInput({ claimId, token: invitationTokenParam })
        setBusy('invitation')
        setWorkflowError('')
        setNotice('')
      }
      try {
        const token = await requireToken()
        const preview = await verifyInvitation(token, claimId, invitationTokenParam)
        if (mounted.current && processedInvitation.current === key) setInvitationPreview(preview)
      } catch (verificationError) {
        const message = verificationError instanceof Error ? verificationError.message : 'The invitation could not be verified.'
        if (/verify|email/i.test(message)) {
          try {
            const token = await requireToken()
            const otp = await sendClaimOtp(token, { claimId, invitationToken: invitationTokenParam })
            if (mounted.current && processedInvitation.current === key) {
              setInvitationOtpSent(true)
              setInvitationMaskedEmail(otp.maskedEmail)
            }
          } catch (otpError) {
            if (mounted.current && processedInvitation.current === key) setWorkflowError(otpError instanceof Error ? otpError.message : message)
          }
        } else if (mounted.current && processedInvitation.current === key) {
          setWorkflowError(message)
        }
      } finally {
        clearRouteSecret()
        if (mounted.current && processedInvitation.current === key) setBusy('')
      }
    }
    void run()
  }, [claimIdParam, invitationTokenParam, requireToken, router])

  const refresh = async () => {
    setRefreshing(true)
    await reload()
    setRefreshing(false)
  }

  const runWithToken = async (label: string, operation: (token: string) => Promise<void>) => {
    setBusy(label)
    setWorkflowError('')
    setNotice('')
    try {
      await operation(await requireToken())
    } catch (operationError) {
      setWorkflowError(operationError instanceof Error ? operationError.message : 'The claim request could not be completed.')
    } finally {
      setBusy('')
    }
  }

  const checkCode = () => {
    const normalized = normalizeCode(code.trim())
    if (normalized.length < 16 || normalized.length > 32) return
    void runWithToken('code-verify', async (token) => {
      const preview = await verifyClaimCode(token, code.trim())
      setCodePreview(preview)
    })
  }

  const openInvitationUrl = () => {
    try {
      const url = new URL(invitationUrl.trim())
      const isInvitationPath = url.pathname.replace(/\/+$/, '') === '/claim-invitation' ||
        url.hostname === 'claim-invitation'
      const claimId = url.searchParams.get('claimId')
      const token = url.searchParams.get('token')
      if (!isInvitationPath || !claimId || !token) throw new Error('Paste a valid invitation link from your institution.')
      setInvitationUrl('')
      setWorkflowError('')
      router.setParams({ claimId, token })
    } catch (urlError) {
      setWorkflowError(urlError instanceof Error ? urlError.message : 'Paste a valid invitation link from your institution.')
    }
  }

  const sendEmailOtp = () => {
    const normalizedEmail = email.trim()
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setWorkflowError('Enter a valid email address.')
      return
    }
    void runWithToken('email-send', async (token) => {
      const result = await sendClaimOtp(token, { email: normalizedEmail })
      setEmailOtp('')
      setEmailOtpSent(true)
      setEmailVerified(false)
      setEmailMasked(result.maskedEmail)
      setEmailCertificates([])
      setNotice(result.message)
    })
  }

  const verifyEmail = () => {
    if (!emailOtpSent || emailOtp.length !== 6) return
    void runWithToken('email-verify', async (token) => {
      await verifyClaimOtp(token, emailOtp, { email: email.trim() })
      const certificates = await getEmailCertificates(token, email.trim())
      setEmailOtp('')
      setEmailVerified(true)
      setEmailCertificates(certificates)
      setNotice('Email verified. Eligible certificates are shown below.')
    })
  }

  const searchInstitution = (nextCriteria: InstitutionSearchCriteria) => {
    setCriteria(nextCriteria)
    setInstitutionSearched(false)
    setInstitutionResults([])
    setInstitutionOtpSent(false)
    setInstitutionOtpVerified(false)
    setInstitutionOtp('')
    setInstitutionMaskedEmail('')
    setApprovalSubmitted(false)
    void runWithToken('institution-search', async (token) => {
      const results = await searchInstitutionCertificates(token, nextCriteria)
      setInstitutionResults(results)
      setInstitutionSearched(true)
    })
  }

  const submitInstitutionSearch = () => {
    if (!institution) return
    const identification: InstitutionSearchCriteria = {
      institutionName: institution,
      holderFullName: fullName.trim(),
      ...(useReference
        ? { institutionReference: reference.trim() }
        : {
            ...(prn.trim() ? { prn: prn.trim() } : {}),
            ...(seatNumber.trim() ? { seatNumber: seatNumber.trim() } : {}),
            ...(dateOfBirth ? { dateOfBirth } : {}),
            ...(motherName.trim() ? { motherName: motherName.trim() } : {}),
          }),
    }
    searchInstitution(identification)
  }

  const sendInstitutionVerification = () => {
    if (!criteria || institutionResults.length !== 1) return
    const candidate = institutionResults[0]
    void runWithToken('institution-send', async (token) => {
      const result = await sendInstitutionOtp(token, candidate.certificateId, criteria)
      setInstitutionOtpSent(true)
      setInstitutionMaskedEmail(result.maskedEmail)
      setInstitutionOtp('')
      setNotice(result.message)
    })
  }

  const verifyInstitutionOwnership = () => {
    if (!criteria || institutionResults.length !== 1 || institutionOtp.length !== 6) return
    const candidate = institutionResults[0]
    void runWithToken('institution-verify', async (token) => {
      const message = await verifyInstitutionOtp(token, candidate.certificateId, criteria, institutionOtp)
      setInstitutionOtp('')
      setInstitutionOtpVerified(true)
      setNotice(message)
    })
  }

  const requestApproval = () => {
    if (!criteria || institutionResults.length !== 1) return
    const candidate = institutionResults[0]
    setConfirmation({ kind: 'approval', certificate: candidate, criteria })
  }

  const confirmClaim = async () => {
    if (!confirmation) return
    const selected = confirmation
    setBusy(`complete-${selected.kind}`)
    setWorkflowError('')
    setNotice('')
    try {
      const token = await requireToken()
      if (selected.kind === 'code') {
        const result = await completeClaimCode(token, code.trim())
        setCode('')
        setCodePreview(null)
        setNotice(`Certificate ${result.certificateId} was successfully claimed.`)
      } else if (selected.kind === 'invitation') {
        if (!invitationInput) throw new Error('The invitation details are no longer available. Open the invitation link again.')
        await completeInvitation(token, invitationInput.claimId, invitationInput.token)
        setInvitationClaimed(true)
        setInvitationPreview(null)
        setInvitationOtp('')
        setNotice('Credential claimed and added to your wallet.')
      } else if (selected.kind === 'email') {
        await claimEmailCertificate(token, selected.certificate.certificateId, email.trim())
        setEmailCertificates((current) => current.filter((item) => item.certificateId !== selected.certificate.certificateId))
        setEmailOtpSent(false)
        setEmailVerified(false)
        setEmailOtp('')
        setNotice(`Certificate ${selected.certificate.certificateId} was successfully claimed. Verify your email again to claim another certificate.`)
      } else if (selected.kind === 'institution') {
        if (!institutionOtpVerified) throw new Error('Verify ownership using the original issued email before claiming.')
        await claimInstitutionCertificate(token, selected.certificate.certificateId, selected.criteria)
        setInstitutionResults([])
        setInstitutionOtpSent(false)
        setInstitutionOtpVerified(false)
        setNotice(`Certificate ${selected.certificate.certificateId} was successfully claimed.`)
      } else {
        await requestInstitutionApproval(token, selected.certificate.certificateId, selected.criteria)
        setInstitutionResults([])
        setApprovalSubmitted(true)
        setNotice('Institutional approval has been requested. You can track its status below.')
      }
      setConfirmation(null)
      await reload()
    } catch (claimError) {
      setWorkflowError(claimError instanceof Error ? claimError.message : 'The claim request could not be completed.')
    } finally {
      setBusy('')
    }
  }

  const discoveryDateInvalid = !!dateOfBirth && !isValidDate(dateOfBirth)
  const canSearchInstitution = !!institution && (useReference
    ? !!reference.trim()
    : !!fullName.trim() && !discoveryDateInvalid && !!(prn.trim() || seatNumber.trim() || dateOfBirth || motherName.trim()))
  const confirmationDetails = confirmation?.kind === 'code'
    ? codePreview
    : confirmation?.kind === 'invitation'
      ? invitationPreview
      : confirmation?.certificate

  return (
    <HolderScreen
      refreshControl={
        <RefreshControl
          refreshing={refreshing || (loading && data !== null)}
          onRefresh={() => void refresh()}
          tintColor={H.brand}
        />
      }
    >
      <PageTitle title="Claim credentials" subtitle="Claim an invitation or request ownership verification for an eligible certificate." />

      {loadError ? (
        <Banner tone="error">
          {loadError}
          <View style={{ marginTop: 8 }}><LinkButton label="Retry loading claims" onPress={() => void reload()} color={H.roseDark} /></View>
        </Banner>
      ) : null}
      {workflowError ? <Banner tone="error">{workflowError}</Banner> : null}
      {notice ? <Banner tone="success">{notice}</Banner> : null}

      <SectionCard title="1. Claim through email invitation" description="Enter the one-time claim code or use the secure invitation link sent by your institution.">
        <TextField
          label="Invitation claim code"
          value={code}
          onChangeText={(value) => { setCode(value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32)); setCodePreview(null) }}
          editable={busy === '' && codePreview === null}
          placeholder="Enter your claim code"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="one-time-code"
          maxLength={32}
          accessibilityLabel="Invitation claim code"
        />
        <Button
          label="Verify code"
          icon="shield-checkmark-outline"
          loading={busy === 'code-verify'}
          disabled={busy !== '' || normalizeCode(code.trim()).length < 16 || normalizeCode(code.trim()).length > 32}
          onPress={checkCode}
        />
        <TextField
          label="Invitation link"
          value={invitationUrl}
          onChangeText={setInvitationUrl}
          placeholder="Paste your institution’s secure invitation link"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Button label="Verify invitation link" icon="link-outline" loading={busy === 'invitation'} disabled={busy !== '' || !invitationUrl.trim()} onPress={openInvitationUrl} />
        {codePreview ? (
          <View style={s.previewBox}>
            <Text style={s.certTitle}>{codePreview.title}</Text>
            <Text style={s.certSub}>Issued by {codePreview.institutionName ?? 'your institution'}</Text>
            <Text style={s.certId}>{codePreview.certificateId}</Text>
            <Button label="Confirm and claim" loading={busy === 'complete-code'} disabled={busy !== ''} onPress={() => setConfirmation({ kind: 'code' })} style={{ marginTop: 12 }} />
            <LinkButton label="Use a different code" onPress={() => setCodePreview(null)} />
          </View>
        ) : null}
        {invitationInput ? (
          <View style={s.previewBox}>
            {invitationPreview ? (
              <>
                <Text style={s.certTitle}>Invitation verified</Text>
                <Text style={s.certSub}>{invitationPreview.title} · {invitationPreview.institutionName ?? 'your institution'}</Text>
                <Text style={s.certId}>{invitationPreview.certificateId}</Text>
                <Button label="Confirm and claim" icon="shield-checkmark-outline" loading={busy === 'complete-invitation'} disabled={busy !== '' || invitationClaimed} onPress={() => setConfirmation({ kind: 'invitation' })} style={{ marginTop: 12 }} />
              </>
            ) : invitationOtpSent && !invitationClaimed ? (
              <>
                <Text style={s.certTitle}>Verify invitation email</Text>
                <Text style={s.hint}>Enter the 6-digit code sent to {invitationMaskedEmail}.</Text>
                <TextField
                  label="Email verification code"
                  value={invitationOtp}
                  onChangeText={(value) => setInvitationOtp(value.replace(/\D/g, '').slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="000000"
                />
                <Button label="Verify and continue" icon="shield-checkmark-outline" loading={busy === 'invitation-verify-otp'} disabled={busy !== '' || invitationOtp.length !== 6} onPress={() => {
                  if (!invitationInput) return
                  void runWithToken('invitation-verify-otp', async (token) => {
                    await verifyClaimOtp(token, invitationOtp, { claimId: invitationInput.claimId, invitationToken: invitationInput.token })
                    setInvitationOtp('')
                    setInvitationPreview(await verifyInvitation(token, invitationInput.claimId, invitationInput.token))
                    setInvitationOtpSent(false)
                  })
                }} />
              </>
            ) : invitationClaimed ? <Text style={s.certTitle}>This invitation has been claimed.</Text> : (
              <Text style={s.hint}>{busy === 'invitation' ? 'Verifying your invitation…' : 'The invitation could not be verified. Check the link or retry from the original email.'}</Text>
            )}
          </View>
        ) : (
          <Banner tone="info">If the link opens in a browser, copy and paste it above. The app only verifies institution-issued invitation tokens; it does not generate them.</Banner>
        )}
      </SectionCard>

      <SectionCard title="2. Claim through issuer email" description="Verify the email address on your certificate to find eligible unclaimed credentials.">
        <TextField
          label="Email address used by the issuer"
          value={email}
          onChangeText={(value) => {
            setEmail(value)
            setEmailOtp('')
            setEmailOtpSent(false)
            setEmailVerified(false)
            setEmailCertificates([])
          }}
          editable={!emailOtpSent || emailVerified}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          maxLength={320}
          placeholder="Enter the email address on your certificate"
          hint="This may differ from your CertifyVault account email."
        />
        <Button label={emailOtpSent ? 'Resend OTP' : 'Send OTP'} icon="send-outline" loading={busy === 'email-send'} disabled={busy !== '' || !EMAIL_PATTERN.test(email.trim())} onPress={sendEmailOtp} />
        {emailOtpSent && !emailVerified ? (
          <>
            <Text style={s.hint}>Enter the six-digit code sent to {emailMasked}. Resending invalidates the previous code.</Text>
            <TextField
              label="Email verification code"
              value={emailOtp}
              onChangeText={(value) => setEmailOtp(value.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              autoComplete="one-time-code"
              placeholder="000000"
            />
            <Button label="Verify email" icon="shield-checkmark-outline" loading={busy === 'email-verify'} disabled={busy !== '' || emailOtp.length !== 6} onPress={verifyEmail} />
          </>
        ) : null}
        {emailVerified && emailCertificates.length === 0 ? <EmptyState>No eligible unclaimed certificates were found for this verified email.</EmptyState> : null}
        {emailCertificates.map((certificate) => (
          <View key={certificate.certificateId} style={s.previewBox}>
            <Text style={s.certTitle}>{certificate.title}</Text>
            <Text style={s.certSub}>{certificate.institutionName ?? 'Issuing institution'}</Text>
            <Text style={s.certId}>Certificate ID: {certificate.certificateId}</Text>
            <Button label="Claim certificate" icon="shield-checkmark-outline" disabled={busy !== ''} onPress={() => setConfirmation({ kind: 'email', certificate })} style={{ marginTop: 12 }} />
          </View>
        ))}
      </SectionCard>

      <SectionCard title="3. Personal / institutional identification" description="Identify an issued certificate through your institution's reference or matching student details.">
        <SelectField
          label="Institution"
          value={institution}
          onChange={setInstitution}
          options={institutions.map((name) => ({ value: name, label: name }))}
          placeholder={loading ? 'Loading institutions…' : 'Select an institution'}
          disabled={busy !== ''}
          required
        />
        <View style={{ gap: 8 }}>
          <Text style={s.fieldLabel}>Identification method</Text>
          <View style={s.methodRow}>
            <Chip rounded="md" label="Institution reference" active={useReference} onPress={() => setUseReference(true)} />
            <Chip rounded="md" label="Institution details" active={!useReference} onPress={() => setUseReference(false)} />
          </View>
        </View>
        {useReference ? (
          <TextField label="Institution reference" value={reference} onChangeText={setReference} maxLength={255} autoCapitalize="characters" placeholder="Reference provided by your institution" />
        ) : (
          <>
            <TextField label="Full name" required value={fullName} onChangeText={setFullName} maxLength={255} autoComplete="name" />
            <TextField label="PRN / enrollment number" value={prn} onChangeText={setPrn} maxLength={255} autoCapitalize="characters" />
            <TextField label="Seat / roll number" value={seatNumber} onChangeText={setSeatNumber} maxLength={255} autoCapitalize="characters" />
            <TextField label="Date of birth" value={dateOfBirth} onChangeText={setDateOfBirth} placeholder="YYYY-MM-DD" maxLength={10} error={discoveryDateInvalid ? 'Enter a valid date in YYYY-MM-DD format.' : undefined} />
            <TextField label="Mother’s name" value={motherName} onChangeText={setMotherName} maxLength={255} />
          </>
        )}
        <Button label="Search certificates" icon="search-outline" loading={busy === 'institution-search'} disabled={busy !== '' || !canSearchInstitution} onPress={submitInstitutionSearch} />
        {institutionSearched && !institutionResults.length && !busy.startsWith('institution-search') ? <EmptyState>No eligible certificates were found for those details.</EmptyState> : null}
        {institutionResults.length > 1 ? <Banner tone="warning">Multiple certificates matched. Add more identification details and search again.</Banner> : null}
        {institutionResults.length === 1 && !institutionOtpVerified ? (
          <View style={s.previewBox}>
            <Text style={s.certTitle}>Verify ownership</Text>
            <Text style={s.hint}>Certificate details remain hidden until ownership is verified through the original issued email.</Text>
            {!institutionOtpSent ? (
              <Button label="Send code to original issued email" icon="mail-outline" loading={busy === 'institution-send'} disabled={busy !== '' || !criteria} onPress={sendInstitutionVerification} style={{ marginTop: 12 }} />
            ) : (
              <>
                <Text style={s.hint}>Enter the 6-digit code sent to {institutionMaskedEmail}.</Text>
                <TextField label="Email verification code" value={institutionOtp} onChangeText={(value) => setInstitutionOtp(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" placeholder="000000" />
                <Button label="Verify ownership" icon="shield-checkmark-outline" loading={busy === 'institution-verify'} disabled={busy !== '' || institutionOtp.length !== 6} onPress={verifyInstitutionOwnership} />
              </>
            )}
            <LinkButton label="No access to the original email? Request institutional approval" onPress={requestApproval} />
          </View>
        ) : null}
        {institutionResults.length === 1 && institutionOtpVerified ? (
          <View style={s.previewBox}>
            <Text style={s.certTitle}>{institutionResults[0].title}</Text>
            <Text style={s.certSub}>{institutionResults[0].institutionName ?? 'Issuing institution'}</Text>
            <Text style={s.certId}>Certificate ID: {institutionResults[0].certificateId}</Text>
            {institutionResults[0].issueDate || institutionResults[0].expiryDate ? (
              <Text style={s.hint}>
                {institutionResults[0].issueDate ? `Issued: ${formatDate(institutionResults[0].issueDate)}` : ''}
                {institutionResults[0].expiryDate ? `  Expires: ${formatDate(institutionResults[0].expiryDate)}` : ''}
              </Text>
            ) : null}
            <Button label="Confirm and claim" icon="shield-checkmark-outline" disabled={busy !== ''} onPress={() => criteria && setConfirmation({ kind: 'institution', certificate: institutionResults[0], criteria })} style={{ marginTop: 12 }} />
          </View>
        ) : null}
        {approvalSubmitted ? <Banner tone="warning">Institutional approval was requested. Track the result in Invitation and request status below.</Banner> : null}
      </SectionCard>

      <SectionCard title="Invitation and request status">
        {loading && !data ? <Text style={s.hint}>Loading invitations and requests…</Text> : statuses.length === 0 ? (
          <EmptyState>No invitations or claim requests found.</EmptyState>
        ) : statuses.map((entry) => (
          <View key={entry.certificateId} style={s.statusRow}>
            <View style={s.statusTitleRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.certTitle}>{entry.title}</Text>
                <Text style={s.certSub}>{entry.institutionName ?? 'Issuing institution'} · {entry.certificateId}</Text>
              </View>
              <StatusPill label={entry.status} tone={statusTone[entry.status]} icon="shield-checkmark-outline" />
            </View>
          </View>
        ))}
      </SectionCard>

      <ConfirmModal
        visible={confirmation !== null}
        title={confirmation?.kind === 'approval' ? 'Request institutional approval?' : 'Confirm certificate claim'}
        message={confirmation?.kind === 'approval'
          ? `Ask ${confirmation.certificate.institutionName ?? 'the institution'} to review ownership of “${confirmation.certificate.title}”?`
          : `Claim “${confirmationDetails?.title ?? 'this credential'}”${confirmationDetails?.institutionName ? ` from ${confirmationDetails.institutionName}` : ''}?`}
        confirmLabel={confirmation?.kind === 'approval' ? 'Request approval' : 'Claim certificate'}
        onConfirm={() => void confirmClaim()}
        onCancel={() => setConfirmation(null)}
        destructive={false}
        busy={busy.startsWith('complete-')}
        icon={{ name: confirmation?.kind === 'approval' ? 'business-outline' : 'shield-checkmark-outline', color: H.brand, bg: H.blueBg }}
      />
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  previewBox: { borderRadius: 12, borderWidth: 1, borderColor: '#A7F3D0', backgroundColor: '#F0FDF4', padding: 16, gap: 5 },
  hint: { fontSize: 12, color: H.muted2, lineHeight: 18 },
  certTitle: { fontSize: 15, fontWeight: '600', color: H.navy },
  certSub: { marginTop: 4, fontSize: 13, color: H.muted },
  certId: { marginTop: 5, fontSize: 12, color: H.muted2, lineHeight: 17 },
  fieldLabel: { fontSize: 14, fontWeight: '500', color: H.text2 },
  methodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusRow: { paddingVertical: 15, borderTopWidth: 1, borderTopColor: '#EDF1FA' },
  statusTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
})

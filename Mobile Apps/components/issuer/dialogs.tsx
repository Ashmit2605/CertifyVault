/** Dialogs and detail blocks reused by several issuer screens. */
import { useState } from 'react'
import { Text, View } from 'react-native'
import { H } from '@/constants/dashboardTheme'
import { Dialog } from '@/components/dashboard/overlays'
import { Banner, Button, TextField } from '@/components/dashboard/ui'
import { DetailRow } from '@/components/issuer/ui'
import type { CertificateRecord } from '@/lib/api/certificates'

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Website Certificates "Revoke certificate?" modal: a free-text reason of 10–1000 characters. */
export function RevokeReasonDialog({ certificateId, onClose, onConfirm }: { certificateId: string | null; onClose: () => void; onConfirm: (reason: string) => void | Promise<void> }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const close = () => {
    if (busy) return
    setReason('')
    setError('')
    onClose()
  }

  const confirm = async () => {
    if (reason.trim().length < 10) {
      setError('Enter at least 10 characters explaining the revocation.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim())
      setReason('')
      setError('')
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : 'Certificate could not be revoked.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog visible={!!certificateId} onClose={close} title="Revoke certificate?" subtitle={`${certificateId ?? ''} will be marked revoked only after the blockchain confirms.`}>
      <TextField
        label="Reason"
        required
        value={reason}
        onChangeText={value => { setReason(value); setError('') }}
        placeholder="Explain why this certificate is being revoked."
        multiline
        maxLength={1000}
        error={error || undefined}
      />
      <Text style={{ fontSize: 12, color: H.muted2 }}>{reason.trim().length}/1000 · minimum 10 characters</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Cancel" variant="outline" onPress={close} disabled={busy} style={{ flex: 1 }} />
        <Button label={busy ? 'Submitting…' : 'Confirm revocation'} variant="danger" loading={busy} onPress={confirm} style={{ flex: 1 }} />
      </View>
    </Dialog>
  )
}

/** Field list from the website certificate details modal. */
export function CertificateDetailFields({ cert }: { cert: CertificateRecord }) {
  return (
    <View style={{ gap: 14 }}>
      <DetailRow label="Student" value={cert.studentName} />
      <DetailRow label="Title" value={cert.title} />
      <DetailRow label="Course" value={cert.course} />
      <DetailRow label="Issue date" value={formatDate(cert.issueDate)} />
      <DetailRow label="Lifecycle status" value={cert.status.replaceAll('_', ' ')} />
      <DetailRow label="Blockchain status" value={cert.registrationStatus.replaceAll('_', ' ')} />
      <DetailRow label="SHA-256 of final PDF" value={cert.certificateHash} mono />
      {cert.blockchainTxHash ? <DetailRow label="Transaction" value={cert.blockchainTxHash} mono /> : null}
      {cert.verificationUrl ? <DetailRow label="Signed QR verification URL" value={cert.verificationUrl} mono /> : null}
      {cert.revocationReason ? <Banner tone="error">Revocation reason: {cert.revocationReason}</Banner> : null}
    </View>
  )
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Add-recipient form shared by Students and Recipients (same website fields). */
export function AddRecipientDialog({ visible, title, subtitle, onClose, onAdd }: {
  visible: boolean
  title: string
  subtitle?: string
  onClose: () => void
  onAdd: (input: { recipientName: string; email: string | null; institutionReference: string | null }) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const reset = () => { setName(''); setEmail(''); setReference(''); setError('') }
  const close = () => { if (!busy) { reset(); onClose() } }
  const submit = async () => {
    if (!name.trim() || busy) return
    if (email.trim() && !EMAIL.test(email.trim())) return setError('Enter a valid email address.')
    setBusy(true)
    setError('')
    try {
      await onAdd({ recipientName: name.trim(), email: email.trim() || null, institutionReference: reference.trim() || null })
      reset()
      onClose()
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : 'Recipient could not be created.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog visible={visible} onClose={close} title={title} subtitle={subtitle}>
      <TextField label="Full name" required value={name} onChangeText={setName} maxLength={255} placeholder="e.g. Aditi Rao" autoFocus />
      <TextField label="Email" optional value={email} onChangeText={v => { setEmail(v); setError('') }} maxLength={320} placeholder="student@example.edu" keyboardType="email-address" autoCapitalize="none" />
      <TextField label="Institution reference" optional value={reference} onChangeText={setReference} maxLength={255} placeholder="e.g. STU-2026-041" />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label={busy ? 'Adding…' : title} icon="add" loading={busy} disabled={!name.trim() || busy} onPress={() => void submit()} />
    </Dialog>
  )
}

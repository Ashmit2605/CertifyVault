import { useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as DocumentPicker from 'expo-document-picker'
import { H } from '@/constants/dashboardTheme'
import { Banner, Button, Chip, HolderScreen, TextField } from '@/components/dashboard/ui'
import { Heading, Panel, v } from '@/components/verifier/ui'
import { useApiToken } from '@/lib/api/useApiQuery'
import { verifyByReference, verifyDocument, saveVerifierReport, type ReferenceVerificationReport, type DocumentVerificationReport } from '@/lib/api/verification'

type Mode = 'reference' | 'document' | 'qr'

export default function VerifyCertificate() {
  const requireToken = useApiToken()
  const [mode, setMode] = useState<Mode>('reference')
  const [reference, setReference] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [referenceResult, setReferenceResult] = useState<ReferenceVerificationReport | null>(null)
  const [documentResult, setDocumentResult] = useState<DocumentVerificationReport | null>(null)
  const [permission, requestPermission] = useCameraPermissions()
  const scanLock = useRef(false)

  const verifyReference = async (value: string) => {
    if (!value.trim() || loading) return
    setLoading(true); setError(''); setReferenceResult(null); setDocumentResult(null)
    try {
      const token = await requireToken()
      setReferenceResult(await verifyByReference(token, value.trim()))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not verify this credential.')
    } finally { setLoading(false); scanLock.current = false }
  }

  const chooseDocument = async () => {
    if (loading) return
    setError('')
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/png', 'image/jpeg'],
      copyToCacheDirectory: true,
    })
    if (picked.canceled) return
    const file = picked.assets[0]
    if ((file.size ?? 0) > 15 * 1024 * 1024) {
      setError('Uploaded certificates must be 15 MB or smaller.')
      return
    }
    setLoading(true); setReferenceResult(null); setDocumentResult(null)
    try {
      const token = await requireToken()
      setDocumentResult(await verifyDocument(token, { uri: file.uri, name: file.name, mimeType: file.mimeType }))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Document verification failed.')
    } finally { setLoading(false) }
  }

  const saveResult = async () => {
    if (loading) return
    setLoading(true); setError('')
    try {
      const token = await requireToken()
      if (referenceResult) {
        await saveVerifierReport(token, {
          verificationMode: 'reference_lookup',
          certificateId: referenceResult.certificateId,
          status: referenceResult.status,
          overallOutcome: referenceResult.valid ? 'VERIFIED_AUTHENTIC' : 'MANUAL_REVIEW',
          authenticityScore: referenceResult.valid ? 100 : null,
          studentName: referenceResult.certificate?.studentName ?? null,
          certificateTitle: referenceResult.certificate?.title ?? null,
          institutionName: referenceResult.certificate?.institutionName ?? null,
          reportJson: referenceResult as unknown as Record<string, unknown>,
          sendTo: 'none',
          isSaved: true,
        })
      } else if (documentResult) {
        await saveVerifierReport(token, {
          verificationMode: 'ocr_document',
          certificateId: documentResult.originalRecord?.certificateId ?? null,
          status: documentResult.status,
          overallOutcome: documentResult.status === 'VERIFIED_MATCH' ? 'VERIFIED_AUTHENTIC' : documentResult.status === 'MISMATCH' ? 'VERIFIED_TAMPERED' : 'MANUAL_REVIEW',
          studentName: null,
          certificateTitle: null,
          institutionName: documentResult.originalRecord?.institutionName ?? null,
          reportJson: documentResult as unknown as Record<string, unknown>,
          sendTo: 'none',
          isSaved: true,
        })
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save the report.')
    } finally { setLoading(false) }
  }

  if (referenceResult || documentResult) {
    const result = referenceResult
    return (
      <HolderScreen>
        <Heading eyebrow="Verification result" title={result?.valid || documentResult?.status === 'VERIFIED_MATCH' ? 'Verified' : 'Verification result'} />
        <Button label="Verify another" icon="refresh" variant="outline" onPress={() => { setReferenceResult(null); setDocumentResult(null) }} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Panel>
          {result ? (
            <>
              <Text style={v.sectionTitle}>{result.certificate?.title ?? 'Certificate verification'}</Text>
              <Text style={v.body}>Certificate ID: {result.certificateId}</Text>
              <Text style={v.body}>Issuer: {result.certificate?.institutionName ?? '—'}</Text>
              <Text style={v.body}>Holder: {result.certificate?.studentName ?? '—'}</Text>
              <Text style={v.body}>Status: {result.status}</Text>
              <Text style={v.body}>VC signature: {result.cryptographicChecks?.vcSignature.status ?? 'NOT_AVAILABLE'}</Text>
              <Text style={v.body}>Blockchain: {result.cryptographicChecks?.blockchain.status ?? 'NOT_CHECKED'}</Text>
            </>
          ) : documentResult ? (
            <>
              <Text style={v.sectionTitle}>{documentResult.status.replaceAll('_', ' ')}</Text>
              {documentResult.reasons.map(reason => <Text key={reason} style={v.body}>• {reason}</Text>)}
              {documentResult.originalRecord ? (
                <>
                  <Text style={v.body}>Certificate ID: {documentResult.originalRecord.certificateId}</Text>
                  <Text style={v.body}>Issuer: {documentResult.originalRecord.institutionName ?? '—'}</Text>
                  <Text style={v.body}>Lifecycle: {documentResult.originalRecord.lifecycleStatus}</Text>
                </>
              ) : null}
            </>
          ) : null}
          <Button label={loading ? 'Saving…' : 'Save verification report'} icon="bookmark-outline" loading={loading} onPress={() => void saveResult()} />
        </Panel>
      </HolderScreen>
    )
  }

  return (
    <HolderScreen>
      <Heading eyebrow="Credential integrity" title="Verify a certificate" subtitle="Use the backend verification workflow." />
      <View style={s.tabs}>
        {(['reference', 'document', 'qr'] as Mode[]).map(item => (
          <Chip key={item} label={item === 'reference' ? 'Certificate ID' : item === 'document' ? 'Upload' : 'QR scan'} active={mode === item} onPress={() => setMode(item)} />
        ))}
      </View>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {mode === 'reference' ? (
        <Panel>
          <TextField label="Certificate ID or verification link" value={reference} onChangeText={setReference} autoCapitalize="none" />
          <Button label={loading ? 'Checking proof…' : 'Verify credential'} icon="shield-checkmark-outline" loading={loading} onPress={() => void verifyReference(reference)} />
        </Panel>
      ) : mode === 'document' ? (
        <Panel>
          <Text style={v.body}>Upload a PDF, PNG, JPG or JPEG certificate. Maximum size: 15 MB.</Text>
          <Button label={loading ? 'Analyzing document…' : 'Choose document'} icon="cloud-upload-outline" loading={loading} onPress={() => void chooseDocument()} />
        </Panel>
      ) : (
        <Panel>
          {!permission?.granted ? (
            <Button label="Allow camera" icon="camera-outline" onPress={() => void requestPermission()} />
          ) : (
            <View style={s.cameraWrap}>
              <CameraView
                style={s.camera}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  if (scanLock.current) return
                  scanLock.current = true
                  setMode('reference')
                  setReference(data)
                  void verifyReference(data)
                }}
              />
            </View>
          )}
        </Panel>
      )}
    </HolderScreen>
  )
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cameraWrap: { height: 360, borderRadius: 16, overflow: 'hidden', backgroundColor: H.navy },
  camera: { flex: 1 },
})

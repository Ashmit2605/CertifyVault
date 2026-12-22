/**
 * Verify a certificate (website: /verifierdashboard/verify). Results come from
 * local sample data and are labelled as such.
 */
import { useState } from 'react'
import { Text } from 'react-native'
import { Banner, HolderScreen } from '@/components/dashboard/ui'
import { checkSampleCredential } from '@/components/verifier/credentialCheck'
import { Heading, Panel, v } from '@/components/verifier/ui'
import VerificationInput from '@/components/verifier/VerificationInput'
import VerificationResult from '@/components/verifier/VerificationResult'
import type { CredentialCheckResult } from '@/data/verifierMockData'

export default function VerifyCertificate() {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<CredentialCheckResult | null>(null)
  const [error, setError] = useState('')

  const verify = async (certificateId: string) => {
    setLoading(true)
    setError('')
    try {
      setResult(await checkSampleCredential(certificateId))
    } catch (checkError) {
      setError(checkError instanceof Error ? checkError.message : 'This credential could not be verified.')
    } finally {
      setLoading(false)
    }
  }

  if (result) {
    return (
      <HolderScreen key="result">
        <VerificationResult result={result} onReset={() => setResult(null)} />
      </HolderScreen>
    )
  }

  return (
    <HolderScreen key="form">
      <Heading
        eyebrow="Credential integrity"
        title="Verify a certificate"
        subtitle="Check the issuer-signed proof, current credential status, and blockchain integrity."
      />
      <Panel>
        <VerificationInput onVerify={certificateId => void verify(certificateId)} loading={loading} />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Text style={v.footnote}>
          This version of the app checks sample data only. OCR, document-image analysis, AI-generation detection, and risk
          scoring are not part of this check.
        </Text>
      </Panel>
    </HolderScreen>
  )
}
